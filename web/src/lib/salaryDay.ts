import { addMonths, diffDays, endOfMonth, startOfMonth } from './dates'
import { dueItems } from './selectors'
import type { AppData, Id, ISODate } from '../types'

/** The salary day in a given month: the chosen day, or the month's last day when it's shorter (the 31st in February). */
function paydayIn(month: ISODate, day: number): ISODate {
  const last = Number(endOfMonth(month).slice(8, 10))
  return `${month.slice(0, 7)}-${String(Math.min(day, last)).padStart(2, '0')}`
}

export interface SalaryDaySummary {
  salary: number
  /** The payday this summary is about (today or a few days ago). */
  paidOn: ISODate
  /** The next payday; everything listed falls before it. */
  next: ISODate
  bills: { count: number; total: number }
  subscriptions: { count: number; total: number }
  savings: { count: number; total: number }
  /** Salary less everything above: what's free for everyday spending until the next salary. */
  left: number
}

/** How many days after payday the summary stays on the dashboard. */
export const SALARY_DAY_SHOWN_FOR = 3

/**
 * On payday (and for a few days after): the salary, and what the person is responsible for paying before the next one
 * — bills, subscription renewals, savings and SIP instalments still open — so they see what's free to spend.
 */
export function salaryDaySummary(data: AppData, userId: Id, today: ISODate): SalaryDaySummary | null {
  const user = data.users.find((u) => u.id === userId)
  if (!user?.salary || !user.salaryDay) return null
  const thisMonths = paydayIn(today, user.salaryDay)
  const paidOn = today >= thisMonths ? thisMonths : paydayIn(addMonths(startOfMonth(today), -1), user.salaryDay)
  if (diffDays(paidOn, today) > SALARY_DAY_SHOWN_FOR) return null
  const next = paydayIn(addMonths(startOfMonth(paidOn), 1), user.salaryDay)
  const open = dueItems(data, today).filter((i) => !i.done && i.responsibleUserId === userId && i.dueDate >= paidOn && i.dueDate < next && (i.amount ?? 0) > 0)
  const sum = (module: string) => {
    const list = open.filter((i) => i.module === module)
    return { count: list.length, total: list.reduce((s, i) => s + (i.amount ?? 0), 0) }
  }
  const bills = sum('bills')
  const subscriptions = sum('subscriptions')
  const savings = sum('savings')
  return { salary: user.salary, paidOn, next, bills, subscriptions, savings, left: user.salary - bills.total - subscriptions.total - savings.total }
}
