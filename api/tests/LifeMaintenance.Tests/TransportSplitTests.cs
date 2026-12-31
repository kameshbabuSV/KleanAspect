using System.Text;
using System.Text.Json.Nodes;
using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Tests;

/// <summary>Fuel and transport are separate categories; cabs and metro sorted before the split move to transport.</summary>
public class TransportSplitTests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public TransportSplitTests(ApiFactory api) => _api = api;

    [Fact]
    public void Budget_alerts_count_fuel_and_transport_apart()
    {
        var day = new DateOnly(2026, 12, 10);
        UpiTransaction Upi(string id, decimal amount, UpiCategory c, string? sub = null) =>
            new() { Id = id, Date = day, Amount = amount, Direction = Direction.Debit, Category = c, SubcategoryId = sub, ReviewStatus = ReviewStatus.Confirmed };
        var data = new BudgetData
        {
            UpiTransactions =
            [
                Upi("u_petrol", 2000, UpiCategory.Fuel),
                Upi("u_uber", 450, UpiCategory.Transport),
                Upi("u_old_cab", 300, UpiCategory.Fuel, "transport.cab"),
                Upi("u_old_metro", 60, UpiCategory.Fuel, "transport.metro"),
                Upi("u_toll", 120, UpiCategory.Fuel, "transport.parking"),
            ],
        };
        var spent = BudgetAlerts.SpentIn(data, "2026-12");
        Assert.Equal(2120, spent["transport"]);
        Assert.Equal(810, spent["travel"]);
    }

    [Fact]
    public async Task A_transport_payment_and_its_note_sync()
    {
        var c = await _api.Owner();
        var res = await c.PostAsync("/api/sync", new StringContent("""
        { "upiTransactions": { "upsert": [
            { "id": "u_cab", "date": "2026-12-20", "merchantRaw": "UBER INDIA", "merchantNormalised": "UBER", "amount": 450, "direction": "debit",
              "category": "transport", "categorySource": "default-rule", "reviewStatus": "confirmed", "sourceType": "csv", "paidByUserId": "u_k",
              "note": "Cab to the airport", "createdAt": "2026-12-20T10:00:00Z" } ] } }
        """, Encoding.UTF8, "application/json"));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
        var d = JsonNode.Parse(await c.GetStringAsync("/api/data"))!.AsObject();
        var t = d["upiTransactions"]!.AsArray().Single(x => x!["id"]!.GetValue<string>() == "u_cab")!;
        Assert.Equal("transport", t["category"]!.GetValue<string>());
        Assert.Equal("Cab to the airport", t["note"]!.GetValue<string>());
    }
}
