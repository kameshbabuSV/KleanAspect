using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Api.Reminders;

// Budget alerts: once a category of the month's plan is at or past the household's alert percentage
// (80% unless changed), every morning's notification says so until the month ends.
// What counts as a spend, and where it lands in the plan, mirrors web/src/lib/plan.ts (spendsIn, planLines,
// monthReport): keep them in step, so an alert never disagrees with the Monthly budget page.

/// <summary>What budget alerts are worked out from.</summary>
public class BudgetData
{
    public List<MonthPlan> MonthPlans { get; init; } = [];
    public List<Subcategory> Subcategories { get; init; } = [];
    public List<Payment> Payments { get; init; } = [];
    public List<Bill> Bills { get; init; } = [];
    /// <summary>Bill periods: a bill payment counts in the month its period was due, whenever it was paid.</summary>
    public List<BillOccurrence> Occurrences { get; init; } = [];
    public List<FuelLog> FuelLogs { get; init; } = [];
    public List<MaintenanceRecord> Maintenance { get; init; } = [];
    public List<UpiTransaction> UpiTransactions { get; init; } = [];
}

/// <summary>
/// A plan category at or past the alert percentage. A line that covers several months (<paramref name="Every"/> &gt; 1:
/// a bill every 2 months, fees every 6, insurance every year) compares its last <paramref name="Every"/> months with one period's plan.
/// </summary>
public record BudgetAlert(string Category, string Label, decimal Spent, decimal Plan, int Every)
{
    public bool Yearly => Every == 12;
    public decimal Ratio => Plan > 0 ? Spent / Plan : 0;
    public int Percent => (int)Math.Floor(Ratio * 100);
}

public static class BudgetAlerts
{
    public const int DefaultPercent = 80;

    static readonly Dictionary<string, string> Labels = new()
    {
        ["housing"] = "Housing", ["utilities"] = "Bills & utilities", ["groceries"] = "Groceries", ["food"] = "Food & dining",
        ["transport"] = "Fuel & vehicle", ["travel"] = "Transport", ["shopping"] = "Shopping", ["health"] = "Health", ["loans"] = "Loans & cards",
        ["insurance"] = "Insurance", ["education"] = "Education", ["subscriptions"] = "Subscriptions", ["entertainment"] = "Entertainment",
        ["household"] = "Household", ["personal"] = "Personal care", ["other"] = "Other",
    };

    static string? UpiToPlan(UpiCategory c) => c switch
    {
        UpiCategory.Food => "food",
        UpiCategory.Groceries => "groceries",
        UpiCategory.Pharmacy or UpiCategory.Healthcare => "health",
        UpiCategory.Fuel => "transport",
        UpiCategory.Transport => "travel",
        UpiCategory.Shopping => "shopping",
        UpiCategory.Bills => "utilities",
        UpiCategory.Entertainment => "entertainment",
        UpiCategory.Household => "household",
        UpiCategory.Personal => "personal",
        UpiCategory.Uncategorized => "other",
        _ => null, // SIPs are savings, transfers aren't spending
    };

    static string BillToPlan(BillCategory c) => c switch
    {
        BillCategory.Housing => "housing",
        BillCategory.Utilities or BillCategory.Mobile or BillCategory.Internet => "utilities",
        BillCategory.Loan or BillCategory.CreditCard => "loans",
        BillCategory.Insurance => "insurance",
        BillCategory.Education => "education",
        _ => "other",
    };

    /// <summary>Ready-made subcategories kept under their old id after moving to another category (cabs and metro went from fuel to transport).</summary>
    static readonly Dictionary<string, string> MovedSubs = new() { ["transport.cab"] = "travel", ["transport.metro"] = "travel" };

    /// <summary>The plan category of a subcategory id: "groceries.vegetables", one the household added, or a bare category.</summary>
    static string? CategoryOfSub(BudgetData d, string? id)
    {
        if (string.IsNullOrEmpty(id)) return null;
        if (Labels.ContainsKey(id)) return id;
        if (MovedSubs.TryGetValue(id, out var moved)) return moved;
        var c = id.Contains('.') ? id.Split('.')[0] : d.Subcategories.FirstOrDefault(s => s.Id == id)?.Category;
        return c is not null && Labels.ContainsKey(c) ? c : null;
    }

    /// <summary>Everyday UPI spending: confirmed debits not already counted as a bill payment, not a SIP or a transfer.</summary>
    static bool Everyday(UpiTransaction t) =>
        t.ReviewStatus == ReviewStatus.Confirmed && t.Direction == Direction.Debit && t.Category is not (UpiCategory.Transfers or UpiCategory.Sip)
        && t.LinkedPaymentId is null;

    /// <summary>Each plan category's spend in a month ("2026-12"). Private items are left out: alerts go to every phone.</summary>
    public static Dictionary<string, decimal> SpentIn(BudgetData d, string month)
    {
        bool In(DateOnly date) => date.ToString("yyyy-MM") == month;
        var spent = new Dictionary<string, decimal>();
        void Add(string category, decimal amount) => spent[category] = spent.GetValueOrDefault(category) + amount;

        var bills = d.Bills.ToDictionary(b => b.Id);
        var dueOf = d.Occurrences.ToDictionary(o => o.Id, o => o.DueDate);
        // A bill counts in the month it was due (November's rent paid on 1 December is November's); a subscription when paid.
        DateOnly CountsOn(Payment p) =>
            p.ItemKind == PaymentItemKind.Bill && p.OccurrenceId is { } occ && dueOf.TryGetValue(occ, out var due) ? due : p.PaidOn;
        foreach (var p in d.Payments.Where(p => In(CountsOn(p))))
        {
            if (p.ItemKind == PaymentItemKind.Subscription) Add("subscriptions", p.Amount);
            else Add(bills.TryGetValue(p.ItemId, out var b) ? BillToPlan(b.Category) : "other", p.Amount);
        }
        var fuel = d.FuelLogs.Where(f => In(f.Date)).ToList();
        foreach (var f in fuel) Add("transport", f.TotalCost);
        foreach (var m in d.Maintenance.Where(m => In(m.Date))) Add("transport", m.Cost);
        foreach (var t in d.UpiTransactions.Where(t => In(t.Date) && Everyday(t) && !t.IsPrivate))
        {
            // Fuel fills logged on the Vehicles page already count: UPI fuel payments would count them twice.
            if (fuel.Count > 0 && t.Category == UpiCategory.Fuel && string.IsNullOrEmpty(t.SubcategoryId)) continue;
            if ((CategoryOfSub(d, t.SubcategoryId) ?? UpiToPlan(t.Category)) is { } c) Add(c, t.Amount);
        }
        return spent;
    }

    static string AddMonths(string month, int n)
    {
        var first = DateOnly.ParseExact($"{month}-01", "yyyy-MM-dd").AddMonths(n);
        return first.ToString("yyyy-MM");
    }

    /// <summary>The categories at or past <paramref name="percent"/>% of the month's plan, fullest first. Empty when alerts are off (0).</summary>
    public static List<BudgetAlert> For(BudgetData d, DateOnly today, int percent)
    {
        if (percent <= 0) return [];
        var month = today.ToString("yyyy-MM");
        var plan = d.MonthPlans.Where(p => string.CompareOrdinal(p.Id, month) <= 0).OrderByDescending(p => p.Id, StringComparer.Ordinal).FirstOrDefault();
        if (plan is null) return [];
        var lines = plan.Amounts.Where(a => a.Amount > 0 && Labels.ContainsKey(a.Category)).ToList();
        if (lines.Count == 0) return [];

        // Each month's spending, worked out once: a line every few months is judged on that many months up to this one.
        var months = new List<Dictionary<string, decimal>>();
        decimal Last(string category, int n)
        {
            while (months.Count < n) months.Add(SpentIn(d, AddMonths(month, -months.Count)));
            return months.Take(n).Sum(m => m.GetValueOrDefault(category));
        }

        return lines
            .Select(l => new BudgetAlert(l.Category, Labels[l.Category], Last(l.Category, l.Months), l.Amount, l.Months))
            .Where(a => a.Ratio * 100 >= percent)
            .OrderByDescending(a => a.Ratio)
            .ToList();
    }

    static string Span(int months) => months > 12 && months % 12 == 0 ? $"{months / 12} years" : $"{months} months";

    /// <summary>The morning's budget notification, or null when nothing is near its plan.</summary>
    public static PushMessage? Push(List<BudgetAlert> alerts, bool amounts, DateOnly today, CurrencyCode currency)
    {
        if (alerts.Count == 0) return null;
        string Money(decimal v) => ReminderText.Format(v, currency);
        string Line(BudgetAlert a)
        {
            var what = a.Every switch
            {
                1 => "plan",
                12 => "yearly plan",
                var n when n % 12 == 0 => $"{n / 12}-year plan",
                var n => $"{n}-month plan",
            };
            if (a.Spent > a.Plan) return amounts ? $"{a.Label}: {Money(a.Spent - a.Plan)} over the {what}" : $"{a.Label}: over the {what} ({a.Percent}%)";
            return amounts ? $"{a.Label}: {a.Percent}% of the {what} used ({Money(a.Spent)} of {Money(a.Plan)})" : $"{a.Label}: {a.Percent}% of the {what} used";
        }
        var tag = $"budget-{today:yyyy-MM-dd}";
        if (alerts.Count == 1)
        {
            var a = alerts[0];
            var body = a.Spent > a.Plan
                ? "Ease off on it for the rest of the month. Tap to see where it went."
                : $"{(a.Every > 1 ? $"Over the last {Span(a.Every)}." : "This month so far.")} Tap to see where it went.";
            return new(Line(a), body, "/budget", tag);
        }
        var over = alerts.Count(a => a.Spent > a.Plan);
        var title = over > 0 ? $"Budget: {over} over plan, {alerts.Count - over} close" : $"Budget: {alerts.Count} categories close to plan";
        if (over == alerts.Count) title = $"Budget: {over} categories over plan";
        var lines = alerts.Select(Line).ToList();
        return new(title, string.Join("\n", lines.Take(4)) + (lines.Count > 4 ? $"\n+{lines.Count - 4} more" : ""), "/budget", tag);
    }
}
