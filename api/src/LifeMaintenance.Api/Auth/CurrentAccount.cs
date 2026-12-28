using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Auth;

/// <summary>The login, household and profile the current request acts for.</summary>
public class CurrentAccount : IAccountContext
{
    /// <summary>The household (account) this request reads and changes.</summary>
    public Guid? AccountId { get; set; }
    /// <summary>The household the login created: always exists, made on its first request.</summary>
    public Guid? OwnAccountId { get; set; }
    /// <summary>The Supabase user signed in.</summary>
    public Guid? AuthUserId { get; set; }
    /// <summary>The signed-in login's email.</summary>
    public string Email { get; set; } = "";
    /// <summary>True when the open household is the login's own; false when it joined it with an invite.</summary>
    public bool IsOwner => AccountId is not null && AccountId == OwnAccountId;
    /// <summary>The membership, when the open household is someone else's.</summary>
    public AccountMember? Membership { get; set; }
    /// <summary>The profile opened with its PIN on this device (from the X-Profile-Token header), if any.</summary>
    public string? ProfileId { get; set; }
    public ProfileRole? Role { get; set; }
    public bool IsAdmin => Role == ProfileRole.Admin;

    public Guid RequireAccount() => AccountId ?? throw new UnauthorizedAccessException();
    public Guid RequireUser() => AuthUserId ?? throw new UnauthorizedAccessException();
}

/// <summary>
/// After the token is validated: finds the login's own household (creating it on the first call), switches to a
/// household it joined when the X-Household header names one, and reads the opened profile.
/// </summary>
public class CurrentAccountMiddleware(RequestDelegate next)
{
    /// <summary>The household to act on, when it isn't the login's own (one it joined with an invite).</summary>
    public const string HouseholdHeader = "X-Household";

    public async Task InvokeAsync(HttpContext http, CurrentAccount current, AppDbContext db, ProfileTokens tokens)
    {
        var sub = http.User.FindFirst("sub")?.Value;
        if (http.User.Identity?.IsAuthenticated == true && Guid.TryParse(sub, out var authUserId))
        {
            var email = http.User.FindFirst("email")?.Value ?? "";
            var account = await db.Accounts.SingleOrDefaultAsync(a => a.AuthUserId == authUserId);
            if (account is null)
            {
                account = new Account { AuthUserId = authUserId, Email = email, Settings = new AccountSettings() };
                db.Accounts.Add(account);
                try
                {
                    await db.SaveChangesAsync();
                }
                catch (DbUpdateException)
                {
                    // Two first requests raced; the other one created it.
                    db.ChangeTracker.Clear();
                    account = await db.Accounts.SingleAsync(a => a.AuthUserId == authUserId);
                }
            }
            else if (!string.IsNullOrEmpty(email) && account.Email != email)
            {
                account.Email = email;
                await db.SaveChangesAsync();
            }

            current.AuthUserId = authUserId;
            current.OwnAccountId = account.Id;
            current.Email = email.Length > 0 ? email : account.Email;
            current.AccountId = account.Id;

            // Another household, joined with an invite. Only a current member gets in: someone removed
            // (or a forged header) is told so, and the app goes back to its own household.
            var asked = http.Request.Headers[HouseholdHeader].ToString();
            if (asked.Length > 0 && Guid.TryParse(asked, out var householdId) && householdId != account.Id)
            {
                var membership = await db.AccountMembers.SingleOrDefaultAsync(m => m.AccountId == householdId && m.AuthUserId == authUserId);
                if (membership is null)
                {
                    http.Response.StatusCode = StatusCodes.Status403Forbidden;
                    await http.Response.WriteAsJsonAsync(new { error = "You're no longer a member of that household.", code = "not-a-member" });
                    return;
                }
                current.AccountId = householdId;
                current.Membership = membership;
            }

            if (tokens.Read(http.Request.Headers[ProfileTokens.Header], current.AccountId.Value) is { } profileId)
            {
                // The profile must still exist (an admin may have removed it since).
                var role = await db.Profiles.Where(p => p.Id == profileId).Select(p => (ProfileRole?)p.Role).SingleOrDefaultAsync();
                if (role is not null)
                {
                    current.ProfileId = profileId;
                    current.Role = role;
                }
            }
        }
        await next(http);
    }
}
