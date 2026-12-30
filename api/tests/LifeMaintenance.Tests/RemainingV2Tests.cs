using System.Text;
using System.Text.Json.Nodes;
using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Tests;

/// <summary>Repeating reminders, the joint account, card bills and fuel from UPI, Indian ID documents, bills every 2 months.</summary>
public class RemainingV2Tests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public RemainingV2Tests(ApiFactory api) => _api = api;

    static DateOnly D(string s) => DateOnly.Parse(s);

    [Fact]
    public void A_monthly_reminder_lists_recent_dates_and_the_next_one()
    {
        var c = new CustomReminder { Id = "c1", Title = "Pay maid", Date = D("2026-09-05"), Repeat = Frequency.Monthly };
        var dates = ReminderPlanner.CustomDates(c, D("2026-12-30")).Select(x => x.Id).ToList();
        Assert.Equal(["custom:c1:2026-11-05", "custom:c1:2026-12-05", "custom:c1:2027-01-05"], dates);
        var once = new CustomReminder { Id = "c2", Title = "Call bank", Date = D("2027-01-02") };
        Assert.Equal(["custom:c2"], ReminderPlanner.CustomDates(once, D("2026-12-30")).Select(x => x.Id));
    }

    [Fact]
    public void A_repeating_reminder_fires_on_each_date()
    {
        var data = new HouseholdData { CustomReminders = [new CustomReminder { Id = "c1", Title = "Gas booking", Date = D("2026-10-30"), Repeat = Frequency.Monthly, OwnerUserId = "u_k" }] };
        var firing = ReminderPlanner.FiringToday(data, D("2026-12-30"));
        Assert.Equal("custom:c1:2026-12-30", Assert.Single(firing).Thing.Id);
    }

    [Fact]
    public void Bills_every_two_months_keep_their_day()
    {
        Assert.Equal(D("2027-03-10"), Recurrence.NthDate(Frequency.BiMonthly, D("2027-01-10"), null, 1));
        Assert.Equal(D("2027-05-10"), Recurrence.NthDate(Frequency.BiMonthly, D("2027-01-10"), null, 2));
        Assert.Equal("bi-monthly", EnumText.Format(typeof(Frequency), Frequency.BiMonthly));
    }

    [Fact]
    public void Budget_alerts_skip_a_tracked_card_bill_and_fuel_already_in_the_vehicle_log()
    {
        var day = D("2026-12-10");
        var data = new BudgetData
        {
            Bills = [new Bill { Id = "b_card", Name = "HDFC card", Category = BillCategory.CreditCard, Card = new CardDetails { SpendsTracked = true } },
                     new Bill { Id = "b_loan", Name = "Car loan", Category = BillCategory.Loan }],
            Payments = [new Payment { Id = "p1", ItemKind = PaymentItemKind.Bill, ItemId = "b_card", Amount = 20000, PaidOn = day },
                        new Payment { Id = "p2", ItemKind = PaymentItemKind.Bill, ItemId = "b_loan", Amount = 9000, PaidOn = day }],
            FuelLogs = [new FuelLog { Id = "f1", Date = day, TotalCost = 2000, UpiTransactionId = "u_fuel" }],
            UpiTransactions =
            [
                new UpiTransaction { Id = "u_fuel", Date = day, Amount = 2000, Direction = Direction.Debit, Category = UpiCategory.Fuel, ReviewStatus = ReviewStatus.Confirmed },
                new UpiTransaction { Id = "u_fuel2", Date = day, Amount = 1500, Direction = Direction.Debit, Category = UpiCategory.Fuel, ReviewStatus = ReviewStatus.Confirmed },
            ],
        };
        var spent = BudgetAlerts.SpentIn(data, "2026-12");
        Assert.Equal(9000, spent["loans"]);
        // The fill from UPI counts once; the other UPI fuel payment, not in the log, still counts.
        Assert.Equal(3500, spent["transport"]);
    }

    [Fact]
    public async Task The_joint_account_and_new_fields_sync_and_Aadhaar_keeps_only_its_last_4()
    {
        var c = await _api.Owner();
        var res = await c.PostAsync("/api/sync", new StringContent("""
        { "potEntries": { "upsert": [ { "id": "pe1", "kind": "deposit", "amount": 30000, "date": "2026-12-01", "userId": "u_k", "createdByUserId": "u_k" } ] },
          "documents": { "upsert": [ { "id": "d1", "title": "Aadhaar · Baby", "kind": "aadhaar", "number": "1234 5678 9012", "forDependentId": "dp1",
              "reminderDaysBefore": [], "ownerUserId": "u_k", "createdOn": "2026-12-01" } ] },
          "customReminders": { "upsert": [ { "id": "c1", "title": "Pay maid", "date": "2027-01-05", "repeat": "monthly", "forDependentId": "dp1", "ownerUserId": "u_k" } ] } }
        """, Encoding.UTF8, "application/json"));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
        var d = JsonNode.Parse(await c.GetStringAsync("/api/data"))!.AsObject();
        Assert.Equal(30000, d["potEntries"]!.AsArray().Single()!["amount"]!.GetValue<decimal>());
        var doc = d["documents"]!.AsArray().Single()!;
        Assert.Equal("9012", doc["number"]!.GetValue<string>());
        Assert.Equal("dp1", doc["forDependentId"]!.GetValue<string>());
        Assert.Equal("monthly", d["customReminders"]!.AsArray().Single()!["repeat"]!.GetValue<string>());
    }
}
