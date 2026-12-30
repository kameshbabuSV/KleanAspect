using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Tests;

/// <summary>One category list: bills and merchant rules carry a Monthly budget category, as UPI payments do.</summary>
public class CategoryListTests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public CategoryListTests(ApiFactory api) => _api = api;

    [Fact]
    public async Task Bills_and_merchant_rules_keep_their_budget_category()
    {
        var c = await _api.Owner();
        var res = await c.PostAsync("/api/sync", new StringContent("""
        { "bills": { "upsert": [
            { "id": "b_home", "name": "Money to Amma & Appa", "category": "other", "subcategoryId": "family.parents", "amountType": "fixed", "amount": 15000,
              "recurrence": { "frequency": "monthly", "startDate": "2027-01-01" }, "reminderDaysBefore": [3], "priority": "normal", "status": "active",
              "createdOn": "2026-12-20", "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k" } ] },
          "merchantMappings": { "upsert": [
            { "id": "mm_r", "merchantKey": "RAJESH KUMAR", "category": "personal", "subcategoryId": "family", "isActive": true, "createdByUserId": "u_k",
              "createdAt": "2026-12-20T10:00:00Z", "updatedAt": "2026-12-20T10:00:00Z" } ] } }
        """, Encoding.UTF8, "application/json"));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
        var d = JsonNode.Parse(await c.GetStringAsync("/api/data"))!.AsObject();
        JsonNode One(string col, string id) => d[col]!.AsArray().Single(x => x!["id"]!.GetValue<string>() == id)!;
        Assert.Equal("family.parents", One("bills", "b_home")["subcategoryId"]!.GetValue<string>());
        Assert.Equal("family", One("merchantMappings", "mm_r")["subcategoryId"]!.GetValue<string>());
    }

    [Fact]
    public void Budget_alerts_count_bills_and_payments_in_the_new_categories()
    {
        var day = new DateOnly(2026, 12, 10);
        var data = new BudgetData
        {
            Bills = [new Bill { Id = "b1", Name = "Daycare", Category = BillCategory.Other, SubcategoryId = "kids.daycare" }, new Bill { Id = "b2", Name = "Rent", Category = BillCategory.Housing }],
            Payments =
            [
                new Payment { Id = "p1", ItemKind = PaymentItemKind.Bill, ItemId = "b1", Amount = 7000, PaidOn = day },
                new Payment { Id = "p2", ItemKind = PaymentItemKind.Bill, ItemId = "b2", Amount = 18000, PaidOn = day },
            ],
            UpiTransactions =
            [
                new UpiTransaction { Id = "u1", Date = day, Amount = 1200, Direction = Direction.Debit, Category = UpiCategory.Personal, SubcategoryId = "family", ReviewStatus = ReviewStatus.Confirmed },
                new UpiTransaction { Id = "u2", Date = day, Amount = 300, Direction = Direction.Debit, Category = UpiCategory.Pharmacy, ReviewStatus = ReviewStatus.Confirmed },
            ],
        };
        var spent = BudgetAlerts.SpentIn(data, "2026-12");
        Assert.Equal(7000, spent["kids"]);
        Assert.Equal(18000, spent["housing"]);
        Assert.Equal(1200, spent["family"]);
        Assert.Equal(300, spent["health"]);
    }
}
