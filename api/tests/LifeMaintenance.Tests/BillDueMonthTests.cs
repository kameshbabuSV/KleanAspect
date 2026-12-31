using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Tests;

/// <summary>A bill payment counts in the month its period was due, whenever it was paid (late or early).</summary>
public class BillDueMonthTests
{
    [Fact]
    public void A_late_and_an_on_time_payment_each_count_in_their_own_month()
    {
        var rent = new Bill { Id = "b_rent", Name = "Rent", Category = BillCategory.Housing };
        BillOccurrence Due(string id, DateOnly d) => new() { Id = id, BillId = rent.Id, DueDate = d, AmountDue = 25000 };
        Payment Paid(string id, string occ, DateOnly on) => new() { Id = id, ItemKind = PaymentItemKind.Bill, ItemId = rent.Id, OccurrenceId = occ, Amount = 25000, PaidOn = on };
        var data = new BudgetData
        {
            Bills = [rent],
            Occurrences = [Due("o_nov", new(2026, 11, 1)), Due("o_dec", new(2026, 12, 1)), Due("o_jan", new(2027, 1, 1))],
            Payments =
            [
                Paid("p_nov", "o_nov", new(2026, 12, 1)),  // November's, paid late on 1 December
                Paid("p_dec", "o_dec", new(2026, 12, 31)), // December's, paid on 31 December
            ],
        };
        Assert.Equal(25000, BudgetAlerts.SpentIn(data, "2026-11")["housing"]);
        Assert.Equal(25000, BudgetAlerts.SpentIn(data, "2026-12")["housing"]);

        // January's paid early, on 30 December: January's.
        data.Payments.Add(Paid("p_jan", "o_jan", new(2026, 12, 30)));
        Assert.Equal(25000, BudgetAlerts.SpentIn(data, "2026-12")["housing"]);
        Assert.Equal(25000, BudgetAlerts.SpentIn(data, "2027-01")["housing"]);
    }
}
