using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace LifeMaintenance.Tests;

/// <summary>Several logins in one household: invites, claiming a profile, switching, removing and leaving.</summary>
public class HouseholdLoginTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    /// <summary>A client for a login acting in another household (and, if given, with a profile open there).</summary>
    HttpClient In(Guid user, Guid household, string? profileToken = null, bool justEnteredPassword = false)
    {
        var c = api.As(user, justEnteredPassword);
        c.DefaultRequestHeaders.Add("X-Household", household.ToString());
        if (profileToken is not null) c.DefaultRequestHeaders.Add("X-Profile-Token", profileToken);
        return c;
    }

    static async Task<JsonNode> Json(HttpResponseMessage res)
    {
        var text = await res.Content.ReadAsStringAsync();
        Assert.True(res.IsSuccessStatusCode, text);
        return JsonNode.Parse(text)!;
    }

    static async Task<string?> Code(HttpResponseMessage res) => JsonNode.Parse(await res.Content.ReadAsStringAsync())?["code"]?.GetValue<string>();

    /// <summary>Arjun's household with a profile waiting for Meera, and an invite for it. Returns (Arjun's client, household id, token).</summary>
    async Task<(HttpClient arjun, Guid household, string token)> InviteMeera(Guid arjunUser)
    {
        var arjun = await api.Owner(arjunUser);
        await Json(await arjun.PostAsJsonAsync("/api/profiles/invited", new { id = "u_m", name = "Meera", relationship = "spouse" }));
        var invite = await Json(await arjun.PostAsJsonAsync("/api/household/invites", new { profileId = "u_m" }));
        var households = await Json(await arjun.GetAsync("/api/households"));
        return (arjun, Guid.Parse(households[0]!["id"]!.GetValue<string>()), invite["token"]!.GetValue<string>());
    }

    /// <summary>Meera joins and claims her profile with PIN 2468; returns the profile token.</summary>
    async Task<string> JoinAndClaim(Guid meeraUser, Guid household, string token)
    {
        var joined = await Json(await api.As(meeraUser).PostAsync($"/api/join/{token}", null));
        Assert.Equal(household.ToString(), joined["householdId"]!.GetValue<string>());
        Assert.Equal("u_m", joined["profileId"]!.GetValue<string>());
        var session = await Json(await In(meeraUser, household).PostAsJsonAsync("/api/profiles/u_m/claim", new { pin = "2468" }));
        return session["token"]!.GetValue<string>();
    }

    [Fact]
    public async Task Meera_joins_with_the_link_claims_her_profile_and_sees_the_household()
    {
        var arjunUser = Guid.NewGuid();
        var meeraUser = Guid.NewGuid();
        var (arjun, household, token) = await InviteMeera(arjunUser);

        // Before signing in, the link says who it's from.
        var preview = await Json(await api.CreateClient().GetAsync($"/api/join/{token}"));
        Assert.Equal("Kamesh", preview["invitedBy"]!.GetValue<string>());
        Assert.Equal("Meera", preview["profileName"]!.GetValue<string>());
        Assert.Equal("Kamesh's household", preview["householdName"]!.GetValue<string>());

        // Waiting for Meera: nobody can open it or give it a PIN, the household's own login included.
        Assert.Equal("awaiting-invite", await Code(await arjun.PostAsJsonAsync("/api/profiles/u_m/unlock", new { pin = "1234" })));
        Assert.Equal("awaiting-invite", await Code(await api.As(arjunUser, justEnteredPassword: true).PostAsJsonAsync("/api/profiles/u_m/pin", new { pin = "1234" })));

        var meeraToken = await JoinAndClaim(meeraUser, household, token);

        // Her switcher lists only Arjun's household: her own untouched one is hidden.
        var mine = await Json(await api.As(meeraUser).GetAsync("/api/households"));
        var only = Assert.Single(mine.AsArray());
        Assert.Equal(household.ToString(), only!["id"]!.GetValue<string>());
        Assert.False(only["own"]!.GetValue<bool>());

        // She sees the household's data, with her profile open.
        var data = await Json(await In(meeraUser, household, meeraToken).GetAsync("/api/data"));
        Assert.Contains(data["users"]!.AsArray(), u => u!["name"]!.GetValue<string>() == "Kamesh");

        // Arjun sees her login.
        var logins = await Json(await arjun.GetAsync("/api/household/logins"));
        Assert.Equal(2, logins["logins"]!.AsArray().Count);
        Assert.Empty(logins["invites"]!.AsArray());
    }

    [Fact]
    public async Task A_link_works_once_and_not_for_your_own_household()
    {
        var arjunUser = Guid.NewGuid();
        var (_, household, token) = await InviteMeera(arjunUser);

        Assert.Equal("own-household", await Code(await api.As(arjunUser).PostAsync($"/api/join/{token}", null)));
        await JoinAndClaim(Guid.NewGuid(), household, token);
        var stranger = await api.As(Guid.NewGuid()).PostAsync($"/api/join/{token}", null);
        Assert.Equal(HttpStatusCode.Gone, stranger.StatusCode);
        Assert.Equal("invite-used", await Code(stranger));
        Assert.Equal(HttpStatusCode.NotFound, (await api.CreateClient().GetAsync("/api/join/not-a-real-token")).StatusCode);
    }

    [Fact]
    public async Task Cancelled_and_expired_links_are_refused()
    {
        var (arjun, _, token) = await InviteMeera(Guid.NewGuid());
        var open = await Json(await arjun.GetAsync("/api/household/logins"));
        var id = open["invites"]![0]!["id"]!.GetValue<string>();
        await arjun.DeleteAsync($"/api/household/invites/{id}");
        Assert.Equal("invite-cancelled", await Code(await api.As(Guid.NewGuid()).PostAsync($"/api/join/{token}", null)));

        // A new link for the same person; then let it run out.
        var again = await Json(await arjun.PostAsJsonAsync("/api/household/invites", new { profileId = "u_m" }));
        using (var scope = api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var invite = await db.HouseholdInvites.SingleAsync(i => i.Id == Guid.Parse(again["id"]!.GetValue<string>()));
            invite.ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(-1);
            await db.SaveChangesAsync();
        }
        Assert.Equal("invite-expired", await Code(await api.As(Guid.NewGuid()).PostAsync($"/api/join/{again["token"]!.GetValue<string>()}", null)));
    }

    [Fact]
    public async Task Only_the_admin_invites()
    {
        var user = Guid.NewGuid();
        await api.Owner(user);
        var member = await api.NewProfile(user, "u_l", "Lekhaa", "1111");
        Assert.Equal("admin-only", await Code(await member.PostAsJsonAsync("/api/household/invites", new { })));
        Assert.Equal("admin-only", await Code(await member.PostAsJsonAsync("/api/profiles/invited", new { name = "Ravi" })));
        Assert.Equal("profile-required", await Code(await api.As(user).PostAsJsonAsync("/api/household/invites", new { })));
    }

    [Fact]
    public async Task Each_login_resets_only_its_own_pin()
    {
        var arjunUser = Guid.NewGuid();
        var meeraUser = Guid.NewGuid();
        var (_, household, token) = await InviteMeera(arjunUser);
        await JoinAndClaim(meeraUser, household, token);

        // Arjun knows his own password, not Meera's: he can't reset her PIN, and she can't reset his.
        Assert.Equal("own-login-only", await Code(await api.As(arjunUser, justEnteredPassword: true).PostAsJsonAsync("/api/profiles/u_m/pin", new { pin = "9999" })));
        Assert.Equal("own-login-only", await Code(await In(meeraUser, household, justEnteredPassword: true).PostAsJsonAsync("/api/profiles/u_k/pin", new { pin = "9999" })));

        // Each resets their own after entering their own password.
        await Json(await In(meeraUser, household, justEnteredPassword: true).PostAsJsonAsync("/api/profiles/u_m/pin", new { pin = "1357" }));
        await Json(await api.As(arjunUser, justEnteredPassword: true).PostAsJsonAsync("/api/profiles/u_k/pin", new { pin = "8642" }));
        await Json(await In(meeraUser, household).PostAsJsonAsync("/api/profiles/u_m/unlock", new { pin = "1357" }));
    }

    [Fact]
    public async Task A_removed_login_is_shut_out_and_their_profile_stays()
    {
        var arjunUser = Guid.NewGuid();
        var meeraUser = Guid.NewGuid();
        var (arjun, household, token) = await InviteMeera(arjunUser);
        var meeraToken = await JoinAndClaim(meeraUser, household, token);

        var logins = await Json(await arjun.GetAsync("/api/household/logins"));
        var meera = logins["logins"]!.AsArray().Single(l => !l!["owner"]!.GetValue<bool>())!;
        Assert.Equal("Meera", meera["profileName"]!.GetValue<string>());
        Assert.Equal(HttpStatusCode.NoContent, (await arjun.DeleteAsync($"/api/household/logins/{meera["id"]!.GetValue<string>()}")).StatusCode);

        var res = await In(meeraUser, household, meeraToken).GetAsync("/api/data");
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        Assert.Equal("not-a-member", await Code(res));
        // Back to just her own household; Meera's profile is still in Arjun's (with her records), without a login.
        var mine = await Json(await api.As(meeraUser).GetAsync("/api/households"));
        Assert.True(Assert.Single(mine.AsArray())!["own"]!.GetValue<bool>());
        var profiles = await Json(await arjun.GetAsync("/api/profiles"));
        Assert.Contains(profiles["profiles"]!.AsArray(), p => p!["name"]!.GetValue<string>() == "Meera");
        // With no login tied to it, the household's own login looks after its PIN again.
        await Json(await api.As(arjunUser, justEnteredPassword: true).PostAsJsonAsync("/api/profiles/u_m/pin", new { pin = "5555" }));
    }

    [Fact]
    public async Task Someone_with_their_own_household_keeps_it_switches_and_can_leave()
    {
        var arjunUser = Guid.NewGuid();
        var meeraUser = Guid.NewGuid();
        // Meera already looks after her parents' bills in her own household.
        await api.NewProfile(meeraUser, "u_own", "Meera");
        var (_, household, token) = await InviteMeera(arjunUser);
        await JoinAndClaim(meeraUser, household, token);

        var both = await Json(await api.As(meeraUser).GetAsync("/api/households"));
        Assert.Equal(2, both.AsArray().Count);
        Assert.Contains(both.AsArray(), h => h!["own"]!.GetValue<bool>() && h["name"]!.GetValue<string>() == "Meera's household");

        // Without the header she's in her own; with it, in Arjun's.
        var ownProfiles = await Json(await api.As(meeraUser).GetAsync("/api/profiles"));
        Assert.Equal("u_own", Assert.Single(ownProfiles["profiles"]!.AsArray())!["id"]!.GetValue<string>());
        var arjunsProfiles = await Json(await In(meeraUser, household).GetAsync("/api/profiles"));
        Assert.Equal(2, arjunsProfiles["profiles"]!.AsArray().Count);

        Assert.Equal(HttpStatusCode.NoContent, (await api.As(meeraUser).PostAsync($"/api/households/{household}/leave", null)).StatusCode);
        Assert.Single((await Json(await api.As(meeraUser).GetAsync("/api/households"))).AsArray());
        var ownId = both.AsArray().Single(h => h!["own"]!.GetValue<bool>())!["id"]!.GetValue<string>();
        Assert.Equal("own-household", await Code(await api.As(meeraUser).PostAsync($"/api/households/{ownId}/leave", null)));
    }

    [Fact]
    public async Task Joining_without_a_profile_makes_the_first_new_one_yours()
    {
        var arjunUser = Guid.NewGuid();
        var raviUser = Guid.NewGuid();
        var arjun = await api.Owner(arjunUser);
        var invite = await Json(await arjun.PostAsJsonAsync("/api/household/invites", new { }));
        var joined = await Json(await api.As(raviUser).PostAsync($"/api/join/{invite["token"]!.GetValue<string>()}", null));
        var household = Guid.Parse(joined["householdId"]!.GetValue<string>());
        Assert.Null(joined["profileId"]);

        var created = await In(raviUser, household).PostAsJsonAsync("/api/profiles", new { id = "u_r", name = "Ravi", pin = "4321" });
        await Json(created);
        // It's Ravi's: the owner's login can't reset it.
        Assert.Equal("own-login-only", await Code(await api.As(arjunUser, justEnteredPassword: true).PostAsJsonAsync("/api/profiles/u_r/pin", new { pin = "9999" })));
    }

    [Fact]
    public async Task A_forged_household_header_gets_nowhere()
    {
        var (_, household, _) = await InviteMeera(Guid.NewGuid());
        var res = await In(Guid.NewGuid(), household).GetAsync("/api/profiles");
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        Assert.Equal("not-a-member", await Code(res));
    }
}
