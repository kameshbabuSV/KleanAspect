using System.Text;
using System.Text.Json.Nodes;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Tests;

/// <summary>A subscription renewing on the 31st keeps that day after a short month.</summary>
public class RenewalDayTests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public RenewalDayTests(ApiFactory api) => _api = api;

    [Fact]
    public void Next_renewal_comes_back_to_its_day_after_a_short_month()
    {
        var nov = Recurrence.NextRenewal(new DateOnly(2026, 10, 31), BillingCycle.Monthly, 31);
        Assert.Equal(new DateOnly(2026, 11, 30), nov);
        Assert.Equal(new DateOnly(2026, 12, 31), Recurrence.NextRenewal(nov, BillingCycle.Monthly, 31));
        Assert.Equal(new DateOnly(2027, 2, 28), Recurrence.NextRenewal(new DateOnly(2027, 1, 31), BillingCycle.Monthly, 31));
        Assert.Equal(new DateOnly(2027, 3, 31), Recurrence.NextRenewal(new DateOnly(2027, 2, 28), BillingCycle.Monthly, 31));
    }

    [Fact]
    public async Task The_renewal_day_syncs_and_stays_within_a_month()
    {
        var c = await _api.Owner();
        var res = await c.PostAsync("/api/sync", new StringContent("""
        { "subscriptions": { "upsert": [
            { "id": "s_31", "name": "Month-end club", "category": "other", "price": 99, "billingCycle": "monthly", "nextRenewalDate": "2026-11-30", "renewalDay": 31,
              "autoRenew": "yes", "status": "active", "reminderDaysBefore": [1], "priceHistory": [], "createdOn": "2026-10-01",
              "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k" },
            { "id": "s_bad", "name": "Odd one", "category": "other", "price": 50, "billingCycle": "monthly", "nextRenewalDate": "2027-01-15", "renewalDay": 45,
              "autoRenew": "yes", "status": "active", "reminderDaysBefore": [1], "priceHistory": [], "createdOn": "2026-10-01",
              "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k" } ] } }
        """, Encoding.UTF8, "application/json"));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
        var d = JsonNode.Parse(await c.GetStringAsync("/api/data"))!.AsObject();
        JsonNode One(string id) => d["subscriptions"]!.AsArray().Single(x => x!["id"]!.GetValue<string>() == id)!;
        Assert.Equal(31, One("s_31")["renewalDay"]!.GetValue<int>());
        Assert.Equal(31, One("s_bad")["renewalDay"]!.GetValue<int>());
    }
}
