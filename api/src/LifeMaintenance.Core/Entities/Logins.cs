namespace LifeMaintenance.Core.Entities;

// Several logins in one household. The login that created a household is its owner (Account.AuthUserId);
// others join it with an invite link and become members here. A login can own one household and be a
// member of others, and picks which one it's looking at (the X-Household header).
//
// These two tables are deliberately NOT IAccountScoped: joining reads and writes rows of a household the
// request isn't acting for yet, and the automatic account stamping would move them to the wrong one.
// Every query names its household explicitly.

/// <summary>A login that joined someone else's household with an invite.</summary>
public class AccountMember
{
    public Guid Id { get; set; } = Guid.NewGuid();
    /// <summary>The household (account) joined.</summary>
    public Guid AccountId { get; set; }
    /// <summary>The Supabase user of the login that joined.</summary>
    public Guid AuthUserId { get; set; }
    public string Email { get; set; } = "";
    /// <summary>This login's own profile in the household (claimed from the invite, or created after joining).</summary>
    public string? ProfileId { get; set; }
    public DateTimeOffset JoinedAt { get; set; } = DateTimeOffset.UtcNow;
}

/// <summary>A single-use link that lets one more login join a household.</summary>
public class HouseholdInvite
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    /// <summary>SHA-256 of the link's secret, hex. The secret itself is only ever in the link.</summary>
    public string TokenHash { get; set; } = "";
    /// <summary>The profile made for the person invited, which they claim on joining. Null: they make their own.</summary>
    public string? ProfileId { get; set; }
    /// <summary>The admin profile that made the invite (shown as "Arjun invited you").</summary>
    public string CreatedByProfileId { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? UsedAt { get; set; }
    public Guid? UsedByAuthUserId { get; set; }
    public DateTimeOffset? CancelledAt { get; set; }

    public bool IsOpen(DateTimeOffset now) => UsedAt is null && CancelledAt is null && ExpiresAt > now;
}
