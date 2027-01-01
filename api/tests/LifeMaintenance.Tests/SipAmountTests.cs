using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Tests;

/// <summary>A SIP's instalment over time (amount changes, yearly step-up) and its reminder days. Same cases as lib/sip.ts.</summary>
public class SipAmountTests
{
    static SavingsGoal Sip() => new()
    {
        Id = "g", Name = "Fund", Kind = SavingsGoalKind.Sip, PlannedMonthly = 5000, ContributionDay = 10, CreatedOn = new(2025, 6, 10),
        StartDate = new(2025, 6, 10),
    };

    [Fact]
    public void An_amount_change_applies_from_its_date_and_earlier_instalments_keep_theirs()
    {
        var g = Sip();
        g.AmountChanges = [new() { From = new(2026, 6, 1), Amount = 6000 }];
        Assert.Equal(5000, SipSchedule.AmountOn(g, new(2026, 5, 10)));
        Assert.Equal(6000, SipSchedule.AmountOn(g, new(2026, 6, 10)));
        // The slot for June 2026 asks for the new amount.
        Assert.Equal(6000, SipSchedule.Slots(g, [], new(2026, 6, 5))[0].Amount);
    }

    [Fact]
    public void A_yearly_step_up_raises_the_instalment_on_each_anniversary()
    {
        var g = Sip();
        g.StepUp = new() { By = StepUpBy.Percent, Value = 10 };
        Assert.Equal(5000, SipSchedule.AmountOn(g, new(2026, 6, 9)));
        Assert.Equal(5500, SipSchedule.AmountOn(g, new(2026, 6, 10)));
        Assert.Equal(6050, SipSchedule.AmountOn(g, new(2027, 6, 10)));

        g.StepUp = new() { By = StepUpBy.Amount, Value = 500 };
        Assert.Equal(6000, SipSchedule.AmountOn(g, new(2027, 7, 1)));
    }

    [Fact]
    public void A_change_on_an_anniversary_replaces_that_years_step_up_and_later_ones_build_on_it()
    {
        var g = Sip();
        g.StepUp = new() { By = StepUpBy.Percent, Value = 10 };
        g.AmountChanges = [new() { From = new(2026, 6, 10), Amount = 8000 }];
        Assert.Equal(8000, SipSchedule.AmountOn(g, new(2026, 6, 10)));
        Assert.Equal(8800, SipSchedule.AmountOn(g, new(2027, 6, 10)));
    }

    [Fact]
    public void Auto_debits_record_the_amount_due_on_their_date()
    {
        var g = Sip();
        g.AutoDebit = true;
        g.RecordedThrough = new(2026, 5, 31);
        g.AmountChanges = [new() { From = new(2026, 6, 1), Amount = 6000 }];
        Assert.Equal([new DateOnly(2026, 6, 10)], SipSchedule.AutoInstalments(g, [], new(2026, 6, 10)));
        Assert.Equal(6000, SipSchedule.AmountOn(g, new(2026, 6, 10)));
    }

    [Fact]
    public void Savings_reminders_fire_on_the_days_chosen()
    {
        var g = Sip();
        var today = new DateOnly(2026, 12, 9); // the day before the 10th
        var data = new HouseholdData { SavingsGoals = [g] };
        // Default: 2 days before, so nothing the day before.
        Assert.Empty(ReminderPlanner.FiringToday(data, today));
        g.ReminderDaysBefore = [1, 3];
        Assert.Single(ReminderPlanner.FiringToday(data, today));
        Assert.Single(ReminderPlanner.FiringToday(data, new(2026, 12, 7)));
        Assert.Empty(ReminderPlanner.FiringToday(data, new(2026, 12, 8)));
    }
}
