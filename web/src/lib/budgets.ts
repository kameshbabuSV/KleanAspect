import type { AppData, Budget, Id, ISODate } from '../types'
import { monthOf, monthReport, stillDue } from './plan'
import { everydaySpending } from './upi'

export { everydaySpending }

export type BudgetLevel = 'ok' | 'warn' | 'over'

export interface BudgetStatus {
  budget: Budget
  spent: number
  percent: number
  level: BudgetLevel
  left: number
}

/** How each budget is doing in a month ("2026-12"). Warns at 80%, over at 100%. */
export function budgetStatuses(data: AppData, month: string): BudgetStatus[] {
  const list = data.upiTransactions.filter((t) => t.date.startsWith(month) && everydaySpending(t))
  return data.budgets
    .filter((b) => b.monthlyLimit > 0)
    .map((budget) => {
      const spent = list.filter((t) => !budget.category || t.category === budget.category).reduce((s, t) => s + t.amount, 0)
      const percent = (spent / budget.monthlyLimit) * 100
      return { budget, spent, percent, left: budget.monthlyLimit - spent, level: percent >= 100 ? 'over' : percent >= 80 ? 'warn' : 'ok' } as BudgetStatus
    })
    .sort((a, b) => (a.budget.category ? 1 : 0) - (b.budget.category ? 1 : 0) || b.percent - a.percent)
}

export interface MoneyFlow {
  /** Salaries plus other income this month. */
  income: number
  salaries: number
  /** Rent received, bonuses, interest… (the Income page). */
  otherIncome: number
  /** Bill and subscription payments, savings contributions, fuel and servicing, already paid this month. */
  paid: number
  /** Unpaid bills (overdue included), renewals and savings instalments still due by the end of the month. */
  due: number
  /** Everyday spending so far this month: UPI payments and spends added by hand. */
  spending: number
  /** income − paid − due − spending: what can still be spent this month. Negative when short. */
  left: number
  monthEnd: ISODate
  /** Bills due in earlier months and still unpaid: they count in their own month, so they aren't in "due". */
  overdueEarlier: { total: number; count: number }
  /** People whose salary is missing (so income is understated). */
  missingSalary: Id[]
}

/**
 * Real cash for the month of `today`: what came in, minus what has already gone out, minus what still has to go
 * out before the month ends. It's the Monthly budget's report for the month, cut differently, so the dashboard's
 * "Left this month" and the budget page always show the same number.
 * With `onlyUserId`: that person's income, what they paid, and what they're responsible for.
 */
export function moneyFlow(data: AppData, today: ISODate, onlyUserId?: Id): MoneyFlow {
  const r = monthReport(data, monthOf(today), today, onlyUserId)
  const spends = r.categories.flatMap((c) => c.spends)
  const everyday = spends.filter((s) => s.source === 'upi' || s.source === 'manual').reduce((t, s) => t + s.amount, 0)
  const due = stillDue(data, today, onlyUserId)
  return {
    income: r.income,
    salaries: r.salaries,
    otherIncome: r.otherIncome,
    paid: r.spent - everyday + r.putAside,
    due: due.total,
    spending: everyday,
    left: r.left,
    monthEnd: due.monthEnd,
    overdueEarlier: due.earlier,
    missingSalary: r.earners.filter((e) => e.amount === undefined).map((e) => e.userId),
  }
}
