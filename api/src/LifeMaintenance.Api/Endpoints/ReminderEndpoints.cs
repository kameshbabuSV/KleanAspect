using System.Security.Cryptography;
using System.Text;
using LifeMaintenance.Api.Auth;
using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;
using static LifeMaintenance.Api.Endpoints.ProfileEndpoints;

namespace LifeMaintenance.Api.Endpoints;

/// <summary>A browser's push subscription, as PushSubscription.toJSON() gives it.</summary>
public record PushDeviceRequest(string Endpoint, PushKeys? Keys, bool? HideAmounts = null);
public record PushKeys(string P256dh, string Auth);
public record PushEndpointRequest(string Endpoint);
public record PushDeviceSettings(string Endpoint, bool HideAmounts);
public record PushTestRequest(string? Endpoint);

public static class ReminderEndpoints
{
    public const string JobKeyHeader = "X-Job-Key";

    public static void MapReminderEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/push").RequireAuthorization().WithTags("Reminders");

        // The public key browsers need to subscribe. Not secret.
        api.MapGet("/key", (IPushSender push, ReminderOptions options) =>
            push.Configured
                ? Results.Ok(new { publicKey = options.PushPublicKey })
                : Error(503, "push-unavailable", "Phone notifications aren't set up on the server yet."));

        // This phone now gets the reminders of every household its login is in: its own and any it joined.
        api.MapPost("/devices", async (PushDeviceRequest body, AppDbContext db, CurrentAccount current, CancellationToken ct) =>
        {
            current.RequireAccount();
            if (string.IsNullOrWhiteSpace(body.Endpoint) || !Uri.TryCreate(body.Endpoint, UriKind.Absolute, out var uri) || uri.Scheme != "https"
                || body.Keys is null || string.IsNullOrEmpty(body.Keys.P256dh) || string.IsNullOrEmpty(body.Keys.Auth))
                return Error(400, "invalid-device", "That notification subscription isn't valid.");

            var households = await LoginHouseholds(db, current, ct);
            // A phone handed to another login stops getting the households that login isn't in.
            var ids = households.Select(h => h.Id).ToList();
            db.PushDevices.RemoveRange(await db.PushDevices.IgnoreQueryFilters().Where(d => d.Endpoint == body.Endpoint && !ids.Contains(d.AccountId)).ToListAsync(ct));
            await db.SaveChangesAsync(ct);

            await ForEachHousehold(current, households, async h =>
            {
                var existing = await db.PushDevices.FirstOrDefaultAsync(d => d.Endpoint == body.Endpoint, ct);
                // Re-registering keeps this phone's "show amounts" choice.
                var hide = body.HideAmounts ?? existing?.HideAmounts ?? false;
                var profileId = h.Id == current.AccountId ? current.ProfileId ?? existing?.ProfileId ?? h.ProfileId : existing?.ProfileId ?? h.ProfileId;
                var device = existing ?? db.PushDevices.Add(new PushDevice { Endpoint = body.Endpoint }).Entity;
                device.P256dh = body.Keys.P256dh;
                device.Auth = body.Keys.Auth;
                device.HideAmounts = hide;
                device.ProfileId = profileId;
                device.AuthUserId = current.AuthUserId;
                await db.SaveChangesAsync(ct);
            });
            return Results.NoContent();
        });

        // This phone's own setting: leave amounts out of its notifications.
        api.MapPost("/devices/settings", async (PushDeviceSettings body, AppDbContext db, CurrentAccount current, CancellationToken ct) =>
        {
            current.RequireAccount();
            if (!await db.PushDevices.AnyAsync(d => d.Endpoint == body.Endpoint, ct)) return Error(404, "not-found", "Turn notifications on for this phone first.");
            // It's this phone's choice, so it holds in every household the phone gets reminders from.
            await ForEachHousehold(current, await LoginHouseholds(db, current, ct), async _ =>
            {
                if (await db.PushDevices.FirstOrDefaultAsync(d => d.Endpoint == body.Endpoint, ct) is { } device)
                {
                    device.HideAmounts = body.HideAmounts;
                    await db.SaveChangesAsync(ct);
                }
            });
            return Results.NoContent();
        });

        api.MapPost("/devices/remove", async (PushEndpointRequest body, AppDbContext db, CurrentAccount current, CancellationToken ct) =>
        {
            current.RequireAccount();
            // Notifications off on this phone: off for every household (only the phone itself knows its address).
            db.PushDevices.RemoveRange(await db.PushDevices.IgnoreQueryFilters().Where(d => d.Endpoint == body.Endpoint).ToListAsync(ct));
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // "Send a test": proves notifications reach this phone (or, without an address, every phone of the household).
        api.MapPost("/test", async (PushTestRequest? body, AppDbContext db, CurrentAccount current, IPushSender push, CancellationToken ct) =>
        {
            current.RequireAccount();
            if (!push.Configured) return Error(503, "push-unavailable", "Phone notifications aren't set up on the server yet.");
            var endpoint = body?.Endpoint;
            var devices = await db.PushDevices.Where(d => endpoint == null || d.Endpoint == endpoint).ToListAsync(ct);
            var sent = 0;
            foreach (var d in devices)
            {
                var outcome = await push.SendAsync(d, new PushMessage("Reminders are on", "This is how KleanAspect will remind you about what's due.", "/settings", "test"), ct);
                if (outcome == PushOutcome.Sent) sent++;
                else if (outcome == PushOutcome.Gone) db.PushDevices.Remove(d);
            }
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { sent, devices = devices.Count });
        }).RequireRateLimiting(RateLimits.Sensitive);

        // Called by the scheduler every 15 minutes. Needs the job key; nothing else can start it.
        app.MapPost("/api/jobs/reminders", async (HttpContext http, ReminderOptions options, ReminderJob job, CancellationToken ct) =>
        {
            if (string.IsNullOrEmpty(options.JobKey)) return Results.NotFound();
            var sent = http.Request.Headers[JobKeyHeader].ToString();
            if (!CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(sent), Encoding.UTF8.GetBytes(options.JobKey)))
                return Results.Unauthorized();
            return Results.Ok(await job.RunAsync(ct));
        }).AllowAnonymous().WithTags("Reminders");
    }

    /// <summary>The households the signed-in login is in, with its profile in each (for the record on its phone).</summary>
    static async Task<List<(Guid Id, string ProfileId)>> LoginHouseholds(AppDbContext db, CurrentAccount current, CancellationToken ct)
    {
        var user = current.RequireUser();
        var own = current.OwnAccountId!.Value;
        var list = new List<(Guid, string)> { (own, own == current.AccountId ? current.ProfileId ?? "" : "") };
        list.AddRange((await db.AccountMembers.Where(m => m.AuthUserId == user).Select(m => new { m.AccountId, m.ProfileId }).ToListAsync(ct))
            .Select(m => (m.AccountId, m.ProfileId ?? "")));
        return list;
    }

    /// <summary>
    /// Runs a change once in each household, acting as it: phone rows are stamped with the household being acted for,
    /// so each must be written while acting for its own. Goes back to the request's household afterwards.
    /// </summary>
    static async Task ForEachHousehold(CurrentAccount current, List<(Guid Id, string ProfileId)> households, Func<(Guid Id, string ProfileId), Task> change)
    {
        var acting = current.AccountId;
        try
        {
            foreach (var h in households)
            {
                current.AccountId = h.Id;
                await change(h);
            }
        }
        finally
        {
            current.AccountId = acting;
        }
    }
}
