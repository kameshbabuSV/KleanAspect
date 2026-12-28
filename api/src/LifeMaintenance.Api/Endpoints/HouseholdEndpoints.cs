using System.Security.Cryptography;
using System.Text;
using LifeMaintenance.Api.Auth;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;
using static LifeMaintenance.Api.Endpoints.ProfileEndpoints;

namespace LifeMaintenance.Api.Endpoints;

/// <summary>A household this login can open, for the switcher.</summary>
/// <param name="Id">The household's id: send it as X-Household to open it (not needed for your own).</param>
/// <param name="Own">The login made it; false when it was joined with an invite.</param>
/// <param name="Configured">Has at least one profile (an untouched own household is listed only when it's the only one).</param>
public record HouseholdSummary(Guid Id, string Name, bool Own, bool Configured);

/// <summary>A login in the open household (Household → Logins).</summary>
/// <param name="Id">The membership id (null for the owner, who can't be removed).</param>
public record LoginSummary(Guid? Id, string Email, string? ProfileId, string? ProfileName, bool Owner, DateTimeOffset? JoinedAt);

/// <summary>An invite still waiting to be used.</summary>
public record InviteSummary(Guid Id, string? ProfileId, string? ProfileName, DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt);

public record LoginsAndInvites(List<LoginSummary> Logins, List<InviteSummary> Invites);

/// <summary>Make an invite; <see cref="ProfileId"/> names the profile made for the person (see POST /api/profiles/invited).</summary>
public record NewInvite(string? ProfileId);

/// <summary>A new invite. <see cref="Token"/> is shown once, in the link: the server keeps only its hash.</summary>
public record CreatedInvite(Guid Id, string Token, DateTimeOffset ExpiresAt, string? ProfileName, string InvitedBy, string HouseholdName);

/// <summary>What the join page shows before (and after) signing in.</summary>
public record InvitePreview(string HouseholdName, string InvitedBy, string? ProfileName, DateTimeOffset ExpiresAt);

/// <summary>Joined: open this household (X-Household) and claim <see cref="ProfileId"/> if there is one.</summary>
public record JoinResult(Guid HouseholdId, string HouseholdName, string? ProfileId);

// Several logins in one household. The owner's admin invites people with a single-use link that lasts
// 48 hours; whoever opens it signs in with their own email and joins. A login can belong to several
// households (its own plus ones it joined) and switches between them.
public static class HouseholdEndpoints
{
    public static readonly TimeSpan InviteLasts = TimeSpan.FromHours(48);
    public const int MaxOpenInvites = 10;
    public const int MaxLogins = 12;

    public static void MapHouseholdEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").RequireAuthorization().WithTags("Households");

        // ---- The switcher: households this login can open.
        api.MapGet("/households", async (AppDbContext db, CurrentAccount current) =>
        {
            var user = current.RequireUser();
            var own = current.OwnAccountId!.Value;
            var joined = await db.AccountMembers.Where(m => m.AuthUserId == user).Select(m => m.AccountId).ToListAsync();
            var list = new List<HouseholdSummary>();
            foreach (var id in joined.Prepend(own))
            {
                var configured = await db.Accounts.Where(a => a.Id == id).Select(a => a.Configured).SingleOrDefaultAsync();
                if (id == own && !configured && joined.Count > 0) continue; // an untouched own household only clutters the list
                list.Add(new HouseholdSummary(id, await NameOf(db, id), id == own, configured));
            }
            return list;
        }).WithSummary("Households this login can open (its own and ones it joined)");

        api.MapPost("/households/{id:guid}/leave", async (Guid id, AppDbContext db, CurrentAccount current) =>
        {
            var user = current.RequireUser();
            if (id == current.OwnAccountId) return Error(400, "own-household", "You can't leave your own household.");
            var membership = await db.AccountMembers.SingleOrDefaultAsync(m => m.AccountId == id && m.AuthUserId == user);
            if (membership is null) return Results.NoContent();
            // The change is to that household's profile: act in it, or saving would stamp the profile with this login's own.
            current.AccountId = id;
            await RemoveMembership(db, membership);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).WithSummary("Leave a household you joined (your profile there stays, without your login)");

        // ---- Logins and invites of the open household (its admin).
        api.MapGet("/household/logins", async (AppDbContext db, CurrentAccount current) =>
        {
            if (AdminOnly(current) is { } denied) return denied;
            var accountId = current.RequireAccount();
            var now = DateTimeOffset.UtcNow;
            var profiles = await db.Profiles.AsNoTracking().ToDictionaryAsync(p => p.Id, p => p.Name);
            var account = await db.Accounts.AsNoTracking().SingleAsync(a => a.Id == accountId);
            var admin = await db.Profiles.AsNoTracking().Where(p => p.Role == ProfileRole.Admin).Select(p => new { p.Id, p.Name }).FirstOrDefaultAsync();
            var logins = new List<LoginSummary> { new(null, account.Email, admin?.Id, admin?.Name, true, null) };
            logins.AddRange((await db.AccountMembers.AsNoTracking().Where(m => m.AccountId == accountId).OrderBy(m => m.JoinedAt).ToListAsync())
                .Select(m => new LoginSummary(m.Id, m.Email, m.ProfileId, m.ProfileId is { } p ? profiles.GetValueOrDefault(p) : null, false, m.JoinedAt)));
            var invites = (await db.HouseholdInvites.AsNoTracking().Where(i => i.AccountId == accountId && i.UsedAt == null && i.CancelledAt == null).ToListAsync())
                .Where(i => i.ExpiresAt > now).OrderByDescending(i => i.CreatedAt)
                .Select(i => new InviteSummary(i.Id, i.ProfileId, i.ProfileId is { } p ? profiles.GetValueOrDefault(p) : null, i.CreatedAt, i.ExpiresAt)).ToList();
            return Results.Ok(new LoginsAndInvites(logins, invites));
        }).WithSummary("Who signs in to this household, and invites still open (admin)");

        api.MapDelete("/household/logins/{id:guid}", async (Guid id, AppDbContext db, CurrentAccount current) =>
        {
            if (AdminOnly(current) is { } denied) return denied;
            var membership = await db.AccountMembers.SingleOrDefaultAsync(m => m.Id == id && m.AccountId == current.AccountId);
            if (membership is null) return Results.NoContent();
            await RemoveMembership(db, membership);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).WithSummary("Remove a login from this household (admin); their profile stays, without the login");

        api.MapPost("/household/invites", async (NewInvite body, AppDbContext db, CurrentAccount current) =>
        {
            if (AdminOnly(current) is { } denied) return denied;
            var accountId = current.RequireAccount();
            var now = DateTimeOffset.UtcNow;
            var open = await db.HouseholdInvites.Where(i => i.AccountId == accountId && i.UsedAt == null && i.CancelledAt == null).ToListAsync();
            if (open.Count(i => i.ExpiresAt > now) >= MaxOpenInvites) return Error(400, "too-many", $"There are already {MaxOpenInvites} open invites. Cancel one first.");
            if (await db.AccountMembers.CountAsync(m => m.AccountId == accountId) + 1 >= MaxLogins)
                return Error(400, "too-many", $"A household can have at most {MaxLogins} logins.");

            string? profileName = null;
            if (body.ProfileId is { } profileId)
            {
                var profile = await db.Profiles.SingleOrDefaultAsync(p => p.Id == profileId);
                if (profile is null) return Error(404, "not-found", "That profile no longer exists.");
                if (!profile.AwaitingInvite) return Error(409, "not-invitable", $"{profile.Name} already has a PIN. Invite them without a profile, and they'll make their own.");
                profileName = profile.Name;
                // One link per person: a new one replaces any still open.
                foreach (var old in open.Where(i => i.ProfileId == profileId)) old.CancelledAt = now;
            }

            var token = Base64Url(RandomNumberGenerator.GetBytes(24));
            var invite = new HouseholdInvite
            {
                AccountId = accountId,
                TokenHash = Hash(token),
                ProfileId = body.ProfileId,
                CreatedByProfileId = current.ProfileId!,
                CreatedAt = now,
                ExpiresAt = now + InviteLasts,
            };
            db.HouseholdInvites.Add(invite);
            await db.SaveChangesAsync();
            var by = await db.Profiles.Where(p => p.Id == current.ProfileId).Select(p => p.Name).SingleAsync();
            return Results.Ok(new CreatedInvite(invite.Id, token, invite.ExpiresAt, profileName, by, await NameOf(db, accountId)));
        }).WithSummary("Make a single-use invite link that lasts 48 hours (admin)").RequireRateLimiting(RateLimits.Sensitive);

        api.MapDelete("/household/invites/{id:guid}", async (Guid id, AppDbContext db, CurrentAccount current) =>
        {
            if (AdminOnly(current) is { } denied) return denied;
            var invite = await db.HouseholdInvites.SingleOrDefaultAsync(i => i.Id == id && i.AccountId == current.AccountId);
            if (invite is not null && invite.UsedAt is null) invite.CancelledAt ??= DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).WithSummary("Cancel an invite (admin)");

        // ---- Joining. The preview works before signing in, so the page can say who invited you.
        app.MapGet("/api/join/{token}", async (string token, AppDbContext db) =>
        {
            var invite = await db.HouseholdInvites.AsNoTracking().SingleOrDefaultAsync(i => i.TokenHash == Hash(token));
            if (Closed(invite) is { } closed) return closed;
            return Results.Ok(await PreviewOf(db, invite!));
        }).AllowAnonymous().WithTags("Households").WithSummary("Who an invite is from (no sign-in needed)").RequireRateLimiting(RateLimits.Sensitive);

        api.MapPost("/join/{token}", async (string token, AppDbContext db, CurrentAccount current) =>
        {
            var user = current.RequireUser();
            var invite = await db.HouseholdInvites.SingleOrDefaultAsync(i => i.TokenHash == Hash(token));
            // Opening your own link again after joining just takes you there.
            if (invite?.UsedByAuthUserId == user && await db.AccountMembers.AnyAsync(m => m.AccountId == invite.AccountId && m.AuthUserId == user))
                return Results.Ok(new JoinResult(invite.AccountId, await NameOf(db, invite.AccountId), invite.ProfileId));
            if (Closed(invite) is { } closed) return closed;
            if (invite!.AccountId == current.OwnAccountId) return Error(409, "own-household", "This invite is for your own household. Send it to the person you want to invite.");
            if (await db.AccountMembers.AnyAsync(m => m.AccountId == invite.AccountId && m.AuthUserId == user))
                return Error(409, "already-member", "You're already in this household.");

            // The profile made for them must still be waiting (the admin may have removed it since).
            var profileId = invite.ProfileId;
            if (profileId is not null && !await db.Profiles.IgnoreQueryFilters().AnyAsync(p => p.AccountId == invite.AccountId && p.Id == profileId && p.AwaitingInvite))
                profileId = null;

            invite.UsedAt = DateTimeOffset.UtcNow;
            invite.UsedByAuthUserId = user;
            db.AccountMembers.Add(new AccountMember { AccountId = invite.AccountId, AuthUserId = user, Email = current.Email, ProfileId = profileId });
            await db.SaveChangesAsync();
            return Results.Ok(new JoinResult(invite.AccountId, await NameOf(db, invite.AccountId), profileId));
        }).WithSummary("Join the household an invite is for").RequireRateLimiting(RateLimits.Sensitive);
    }

    static IResult? AdminOnly(CurrentAccount current)
    {
        current.RequireAccount();
        if (current.ProfileId is null) return Error(403, "profile-required", "Choose your profile and enter its PIN.");
        return current.IsAdmin ? null : Error(403, "admin-only", "Only the admin can manage logins and invites.");
    }

    /// <summary>Removes a login from a household. Its profile stays (with the person's records) but no longer belongs to that login.</summary>
    static async Task RemoveMembership(AppDbContext db, AccountMember membership)
    {
        if (membership.ProfileId is { } profileId)
        {
            var profile = await db.Profiles.IgnoreQueryFilters().SingleOrDefaultAsync(p => p.AccountId == membership.AccountId && p.Id == profileId);
            if (profile?.LoginUserId == membership.AuthUserId) profile.LoginUserId = null;
        }
        db.AccountMembers.Remove(membership);
        // Their phones stop getting this household's reminders.
        db.PushDevices.RemoveRange(await db.PushDevices.IgnoreQueryFilters()
            .Where(d => d.AccountId == membership.AccountId && d.AuthUserId == membership.AuthUserId).ToListAsync());
    }

    static IResult? Closed(HouseholdInvite? invite)
    {
        if (invite is null) return Error(404, "invite-not-found", "This invite link isn't valid. Ask for a new one.");
        if (invite.CancelledAt is not null) return Error(410, "invite-cancelled", "This invite was cancelled. Ask for a new one.");
        if (invite.UsedAt is not null) return Error(410, "invite-used", "This invite has already been used. Ask for a new one.");
        if (invite.ExpiresAt <= DateTimeOffset.UtcNow) return Error(410, "invite-expired", "This invite has expired. Ask for a new one.");
        return null;
    }

    static async Task<InvitePreview> PreviewOf(AppDbContext db, HouseholdInvite invite)
    {
        var profiles = db.Profiles.IgnoreQueryFilters().AsNoTracking().Where(p => p.AccountId == invite.AccountId);
        var by = await profiles.Where(p => p.Id == invite.CreatedByProfileId).Select(p => p.Name).SingleOrDefaultAsync() ?? "Someone";
        var name = invite.ProfileId is { } id ? await profiles.Where(p => p.Id == id && p.AwaitingInvite).Select(p => p.Name).SingleOrDefaultAsync() : null;
        return new InvitePreview(await NameOf(db, invite.AccountId), by, name, invite.ExpiresAt);
    }

    /// <summary>The household's name, or "Arjun's household" while it still has the default one.</summary>
    public static async Task<string> NameOf(AppDbContext db, Guid accountId)
    {
        var named = await db.Households.IgnoreQueryFilters().AsNoTracking().Where(h => h.AccountId == accountId).Select(h => h.Name).FirstOrDefaultAsync();
        if (!string.IsNullOrWhiteSpace(named) && named != "Our household") return named;
        var admin = await db.Profiles.IgnoreQueryFilters().AsNoTracking()
            .Where(p => p.AccountId == accountId && p.Role == ProfileRole.Admin).Select(p => p.Name).FirstOrDefaultAsync();
        return admin is null ? "My household" : $"{admin}'s household";
    }

    static string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
    static string Base64Url(byte[] bytes) => System.Buffers.Text.Base64Url.EncodeToString(bytes);
}
