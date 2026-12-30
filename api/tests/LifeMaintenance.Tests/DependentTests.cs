using System.Text;
using System.Text.Json.Nodes;

namespace LifeMaintenance.Tests;

/// <summary>Dependents: people the household looks after who don't use the app, and the bills and spends that are for them.</summary>
public class DependentTests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public DependentTests(ApiFactory api) => _api = api;

    static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    [Fact]
    public async Task A_member_adds_a_dependent_and_bills_and_spends_say_who_they_are_for()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var member = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");

        var res = await member.PostAsync("/api/sync", Body("""
        { "dependents": { "upsert": [ { "id": "dp_baby", "name": "Baby", "relationship": "Son", "birthDate": "2025-12-01", "createdByUserId": "u_l" } ] },
          "bills": { "upsert": [
            { "id": "b_day", "name": "Daycare", "category": "other", "subcategoryId": "kids", "amountType": "fixed", "amount": 7000, "forDependentId": "dp_baby",
              "recurrence": { "frequency": "monthly", "startDate": "2027-01-05" }, "reminderDaysBefore": [3], "priority": "normal", "status": "active",
              "createdOn": "2026-12-20", "createdByUserId": "u_l", "ownerUserId": "u_l", "responsibleUserId": "u_l" } ] },
          "upiTransactions": { "upsert": [
            { "id": "t_doc", "date": "2026-12-20", "merchantRaw": "Pediatrician", "merchantNormalised": "PEDIATRICIAN", "amount": 800, "direction": "debit",
              "category": "healthcare", "categorySource": "manual", "reviewStatus": "confirmed", "sourceType": "manual", "paidByUserId": "u_l",
              "createdAt": "2026-12-20T10:00:00Z", "forDependentId": "dp_baby" } ] } }
        """));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());

        // The admin sees all of it.
        var d = JsonNode.Parse(await admin.GetStringAsync("/api/data"))!.AsObject();
        var baby = d["dependents"]!.AsArray().Single()!;
        Assert.Equal("Baby", baby["name"]!.GetValue<string>());
        Assert.Equal("Son", baby["relationship"]!.GetValue<string>());
        Assert.Equal("2025-12-01", baby["birthDate"]!.GetValue<string>());
        Assert.Equal("dp_baby", d["bills"]!.AsArray().Single(b => b!["id"]!.GetValue<string>() == "b_day")!["forDependentId"]!.GetValue<string>());
        Assert.Equal("dp_baby", d["upiTransactions"]!.AsArray().Single(t => t!["id"]!.GetValue<string>() == "t_doc")!["forDependentId"]!.GetValue<string>());

        // Removing them is a change like any other.
        res = await admin.PostAsync("/api/sync", Body("""{ "dependents": { "delete": ["dp_baby"] } }"""));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
        d = JsonNode.Parse(await member.GetStringAsync("/api/data"))!.AsObject();
        Assert.Empty(d["dependents"]!.AsArray());
    }
}
