using System.Security.Cryptography;
using System.Text;
using LifeMaintenance.Api.Auth;
using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;
using static LifeMaintenance.Api.Endpoints.ProfileEndpoints;

namespace LifeMaintenance.Api.Endpoints;

/// <summary>
/// A calendar subscription: a secret link Google Calendar, Apple Calendar or Outlook checks by itself, so new bills
/// and renewals show up without downloading a file again. Only a hash of the link's secret is kept: the admin sees
/// the link once, and making a new one turns the old one off. Private items are never in it.
/// </summary>
public static class CalendarEndpoints
{
    public static void MapCalendarEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/calendar").WithTags("Calendar");

        // Whether the household has a live link (the link itself can't be shown again).
        api.MapGet("/link", async (AppDbContext db, CurrentAccount current, CancellationToken ct) =>
        {
            var id = current.RequireAccount();
            var hash = await db.Accounts.Where(a => a.Id == id).Select(a => a.CalendarFeedHash).SingleAsync(ct);
            return Results.Ok(new { active = hash is not null });
        }).RequireAuthorization();

        // A new link (any old one stops working).
        api.MapPost("/link", async (HttpRequest request, AppDbContext db, CurrentAccount current, CancellationToken ct) =>
        {
            if (AdminOnly(current) is { } denied) return denied;
            var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(24)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
            var account = await db.Accounts.SingleAsync(a => a.Id == current.AccountId, ct);
            account.CalendarFeedHash = Hash(token);
            await db.SaveChangesAsync(ct);
            var url = $"{BaseUrl(request)}/api/calendar/{token}.ics";
            return Results.Ok(new { url, webcal = "webcal://" + url[(url.IndexOf("://", StringComparison.Ordinal) + 3)..] });
        }).RequireAuthorization();

        // Turn the link off: calendars that subscribed stop getting updates.
        api.MapDelete("/link", async (AppDbContext db, CurrentAccount current, CancellationToken ct) =>
        {
            if (AdminOnly(current) is { } denied) return denied;
            var account = await db.Accounts.SingleAsync(a => a.Id == current.AccountId, ct);
            account.CalendarFeedHash = null;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization();

        // The feed. No sign-in: calendar apps can't sign in, so the secret in the link is the key.
        // ?amounts=1 puts amounts in event titles (left out unless asked: calendars are often shared or synced elsewhere).
        api.MapGet("/{token}.ics", async (string token, bool? amounts, AppDbContext db, CurrentAccount current, TimeProvider time,
            ReminderOptions options, CancellationToken ct) =>
        {
            if (token.Length is < 20 or > 64) return Results.NotFound();
            var hash = Hash(token);
            var accountId = await db.Accounts.Where(a => a.CalendarFeedHash == hash).Select(a => (Guid?)a.Id).SingleOrDefaultAsync(ct);
            if (accountId is null) return Results.NotFound();
            // Act as that household, so every query sees only its rows.
            current.AccountId = accountId;
            var settings = await db.Settings.AsNoTracking().FirstOrDefaultAsync(ct) ?? new AccountSettings();
            var profiles = await db.Profiles.AsNoTracking().ToListAsync(ct);
            var data = await ReminderJob.LoadAsync(db, settings, profiles, ct);
            var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(time.GetUtcNow(), ReminderJob.Zone(settings.Timezone)).DateTime);
            var name = await HouseholdEndpoints.NameOf(db, accountId.Value);
            var ics = CalendarFeed.Build(data, today, name, amounts == true, options.AppUrl, time.GetUtcNow());
            return Results.Text(ics, "text/calendar; charset=utf-8");
        });
    }

    static string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    /// <summary>The API's own address, as the visitor reached it (https behind Render's proxy).</summary>
    static string BaseUrl(HttpRequest r)
    {
        var local = r.Host.Host is "localhost" or "127.0.0.1";
        return $"{(local ? r.Scheme : "https")}://{r.Host}";
    }

    static IResult? AdminOnly(CurrentAccount current)
    {
        current.RequireAccount();
        if (current.ProfileId is null) return Error(403, "profile-required", "Choose your profile and enter its PIN.");
        return current.IsAdmin ? null : Error(403, "admin-only", "Only the admin can make or turn off the calendar link.");
    }
}

/// <summary>The household's due dates as an iCalendar feed. Mirrors web/src/lib/ics.ts (same UIDs, so events don't double up).</summary>
public static class CalendarFeed
{
    public static string Build(HouseholdData data, DateOnly today, string household, bool amounts, string appUrl, DateTimeOffset now)
    {
        var resolved = data.Resolutions.Select(r => r.Id).ToHashSet();
        var things = ReminderPlanner.Things(data, today)
            .Where(t => t.PrivateTo is null && !t.Done && !resolved.Contains(t.Id) && t.DueDate >= today.AddDays(-30) && t.DueDate <= today.AddDays(120))
            .OrderBy(t => t.DueDate).ToList();
        var text = new ReminderText(data, null, appUrl);
        var stamp = now.UtcDateTime.ToString("yyyyMMdd'T'HHmmss'Z'");
        var title = string.IsNullOrWhiteSpace(household) ? "KleanAspect" : $"KleanAspect · {household}";
        var lines = new List<string>
        {
            "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KleanAspect//Due dates//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
            $"X-WR-CALNAME:{Esc(title)}", "X-WR-CALDESC:Bills, renewals and expiries from KleanAspect",
            // Ask calendar apps to check twice a day (Google decides for itself, usually within a day).
            "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H",
        };
        foreach (var t in things)
        {
            var summary = amounts && t.Amount is { } a && a > 0 ? $"{t.Name} {t.Verb} · {text.Money(a)}" : $"{t.Name} {t.Verb}";
            lines.AddRange([
                "BEGIN:VEVENT",
                // Kept from the app's first name: changing it would duplicate events already added to people's calendars.
                $"UID:{System.Text.RegularExpressions.Regex.Replace(t.Id, "[^a-zA-Z0-9:_-]", "_")}@life-maintenance",
                $"DTSTAMP:{stamp}",
                $"DTSTART;VALUE=DATE:{t.DueDate:yyyyMMdd}",
                $"DTEND;VALUE=DATE:{t.DueDate.AddDays(1):yyyyMMdd}",
                $"SUMMARY:{Esc(summary)}",
                $"DESCRIPTION:{Esc($"{text.Whose(t)}\n{appUrl.TrimEnd('/')}{t.Href}")}",
                $"URL:{appUrl.TrimEnd('/')}{t.Href}",
                "TRANSP:TRANSPARENT",
            ]);
            foreach (var n in t.ReminderDays.Append(0).Distinct().OrderByDescending(n => n))
            {
                // 9 AM, n days before the (midnight) start of the all-day event.
                var hours = n * 24 - 9;
                lines.AddRange(["BEGIN:VALARM", "ACTION:DISPLAY", $"DESCRIPTION:{Esc(summary)}", $"TRIGGER:{(hours >= 0 ? "-" : "")}PT{Math.Abs(hours)}H", "END:VALARM"]);
            }
            lines.Add("END:VEVENT");
        }
        lines.Add("END:VCALENDAR");
        return string.Join("\r\n", lines.Select(Fold)) + "\r\n";
    }

    static string Esc(string s) => s.Replace("\\", "\\\\").Replace(";", "\\;").Replace(",", "\\,").Replace("\r\n", "\\n").Replace("\n", "\\n");

    /// <summary>Lines longer than 75 octets are folded (RFC 5545).</summary>
    static string Fold(string line)
    {
        if (Encoding.UTF8.GetByteCount(line) <= 75) return line;
        var sb = new StringBuilder();
        var len = 0;
        var first = true;
        foreach (var rune in line.EnumerateRunes())
        {
            var n = rune.Utf8SequenceLength;
            if (len + n > (first ? 75 : 74))
            {
                sb.Append("\r\n ");
                len = 0;
                first = false;
            }
            sb.Append(rune.ToString());
            len += n;
        }
        return sb.ToString();
    }
}
