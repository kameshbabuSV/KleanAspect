import type { BillingCycle, Frequency, ISODate, Recurrence, Subscription } from '../types'
import { addDays, addMonths, dayOfMonth } from './dates'

const monthsPerStep: Partial<Record<Frequency, number>> = {
  monthly: 1,
  quarterly: 3,
  'half-yearly': 6,
  yearly: 12,
}

/** The k-th due date of a rule (k = 0 is the start date). Month-based rules keep
 *  the original day-of-month anchor so 31st doesn't drift to 28th forever. */
export function nthDate(rule: Recurrence, k: number): ISODate {
  const { frequency, startDate } = rule
  if (frequency === 'one-time') return startDate
  if (frequency === 'weekly') return addDays(startDate, 7 * k)
  if (frequency === 'custom') return addDays(startDate, (rule.intervalDays ?? 30) * k)
  return addMonths(startDate, (monthsPerStep[frequency] ?? 1) * k, dayOfMonth(startDate))
}

/** Every due date of the rule that falls within [from, to]. */
export function datesBetween(rule: Recurrence, from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = []
  if (rule.frequency === 'one-time') {
    if (rule.startDate >= from && rule.startDate <= to) out.push(rule.startDate)
    return out
  }
  for (let k = 0; k < 2000; k++) {
    const d = nthDate(rule, k)
    if (d > to || (rule.endDate && d > rule.endDate)) break
    if (d >= from) out.push(d)
  }
  return out
}

/** Normalises any amount + frequency to a monthly figure for budgeting. */
export function monthlyEquivalent(amount: number, frequency: Frequency | BillingCycle, intervalDays?: number): number {
  switch (frequency) {
    case 'weekly':
      return (amount * 52) / 12
    case 'monthly':
      return amount
    case 'quarterly':
      return amount / 3
    case 'half-yearly':
      return amount / 6
    case 'yearly':
      return amount / 12
    case 'custom':
      return (amount * 365) / 12 / (intervalDays ?? 30)
    case 'one-time':
      return 0
  }
}

const cycleMonths: Record<BillingCycle, number> = { monthly: 1, quarterly: 3, 'half-yearly': 6, yearly: 12 }

/**
 * The renewal after `date`. `anchorDay` is the day of the month it renews on, so a renewal on the 31st
 * comes back to the 31st after a short month (31 Oct, 30 Nov, 31 Dec) instead of staying on the 30th.
 */
export function nextRenewal(date: ISODate, cycle: BillingCycle, anchorDay?: number): ISODate {
  return addMonths(date, cycleMonths[cycle], anchorDay)
}

/** The renewal before `date` (undoing a renewal marked by mistake). */
export function previousRenewal(date: ISODate, cycle: BillingCycle, anchorDay?: number): ISODate {
  return addMonths(date, -cycleMonths[cycle], anchorDay)
}

/** The day of the month a subscription renews on: the one it was set up with (older ones: their current date's). */
export const renewalDayOf = (s: Pick<Subscription, 'renewalDay' | 'nextRenewalDate'>) => s.renewalDay ?? dayOfMonth(s.nextRenewalDate)

/** A subscription moved on to its next renewal, keeping its renewal day (and remembering it, for older ones). */
export function renewed<T extends Pick<Subscription, 'renewalDay' | 'nextRenewalDate' | 'billingCycle' | 'trialEndsOn'>>(s: T): T {
  const day = renewalDayOf(s)
  return { ...s, nextRenewalDate: nextRenewal(s.nextRenewalDate, s.billingCycle, day), renewalDay: day, trialEndsOn: undefined }
}
