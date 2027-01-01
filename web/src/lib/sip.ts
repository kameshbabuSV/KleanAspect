import type { ISODate, SavingsGoal, SavingsTransaction, SipFrequency, SipStepUp } from '../types'
import { addDays, addMonths, diffDays, formatDate, parseISO, sameMonth, startOfMonth, todayISO } from './dates'

// How often a goal's instalment falls due. Goals and older SIPs have no frequency: they're monthly.
// Ported to api/src/LifeMaintenance.Core/SipSchedule.cs — keep the two in step.

export const sipFrequencyLabel: Record<SipFrequency, string> = {
  daily: 'Daily (every business day)',
  weekly: 'Weekly',
  fortnightly: 'Every two weeks',
  monthly: 'Monthly',
  quarterly: 'Every three months',
}

/** Instalments per month, on average, for the "per month" totals. Daily SIPs run on business days (261 a year). */
const perMonth: Record<SipFrequency, number> = { daily: 261 / 12, weekly: 52 / 12, fortnightly: 26 / 12, monthly: 1, quarterly: 1 / 3 }

export const frequencyOf = (g: SavingsGoal): SipFrequency => g.frequency ?? 'monthly'
/** The day the schedule counts from: the first instalment. */
export const scheduleStart = (g: SavingsGoal): ISODate => g.startDate ?? g.createdOn

/** The anniversaries of the first instalment, after it, up to `to`: the days a yearly step-up applies. */
function anniversaries(g: SavingsGoal, to: ISODate): ISODate[] {
  const s = scheduleStart(g)
  const out: ISODate[] = []
  for (let y = 1; y < 100; y++) {
    const a = addMonths(s, 12 * y, parseISO(s).getUTCDate())
    if (a > to) break
    out.push(a)
  }
  return out
}

const stepped = (amount: number, up: SipStepUp) => Math.round(up.by === 'percent' ? amount * (1 + up.value / 100) : amount + up.value)

/**
 * The instalment due on d: the latest amount change on or before d (else the starting amount), raised by the yearly
 * step-up on each anniversary since then. A change made on an anniversary replaces that year's step-up.
 */
export function amountOn(g: SavingsGoal, d: ISODate): number {
  const change = (g.amountChanges ?? []).filter((c) => c.from <= d).sort((a, b) => a.from.localeCompare(b.from)).at(-1)
  let amount = change?.amount ?? g.plannedMonthly
  const up = g.stepUp
  if (up && up.value > 0) for (const a of anniversaries(g, d)) if (!change || a > change.from) amount = stepped(amount, up)
  return amount
}

/** When the instalment next changes after today, and to what: a planned change or the next step-up. */
export function nextAmountChange(g: SavingsGoal, today: ISODate): { from: ISODate; amount: number } | undefined {
  const planned = (g.amountChanges ?? []).filter((c) => c.from > today).sort((a, b) => a.from.localeCompare(b.from))[0]
  const step = g.stepUp && g.stepUp.value > 0 ? anniversaries(g, addMonths(today, 13)).find((a) => a > today) : undefined
  const from = [planned?.from, step].filter((x): x is ISODate => !!x).sort()[0]
  return from ? { from, amount: amountOn(g, from) } : undefined
}

/** "steps up 10% every year", "steps up ₹500 every year". */
export const stepUpText = (up: SipStepUp, money: (n: number) => string) => `steps up ${up.by === 'percent' ? `${up.value}%` : money(up.value)} every year`

/** The reminder days for a goal's instalments (0 = on the day). */
export const reminderDaysOf = (g: SavingsGoal): number[] => g.reminderDaysBefore ?? (frequencyOf(g) === 'daily' ? [0] : [2])

/** What the goal or SIP costs in an average month, at the instalment due on `at` (today by default). */
export const monthlyEquivalent = (g: SavingsGoal, at: ISODate = todayISO()) => amountOn(g, at) * perMonth[frequencyOf(g)]

const isWeekday = (d: ISODate) => {
  const w = parseISO(d).getUTCDay()
  return w !== 0 && w !== 6
}
/** Monday of the week containing d. */
const mondayOf = (d: ISODate) => addDays(d, -((parseISO(d).getUTCDay() + 6) % 7))
export const weekdayName = (d: ISODate) => new Intl.DateTimeFormat('en-IN', { weekday: 'long', timeZone: 'UTC' }).format(parseISO(d))

/** "₹5,000 on day 7", "₹1,000 every Monday", "₹100 every business day"… */
export function scheduleText(g: SavingsGoal, amount: string): string {
  const s = scheduleStart(g)
  switch (frequencyOf(g)) {
    case 'daily':
      return `${amount} every business day`
    case 'weekly':
      return `${amount} every ${weekdayName(s)}`
    case 'fortnightly':
      return `${amount} every other ${weekdayName(s)}`
    case 'quarterly':
      return `${amount} every 3 months on day ${parseISO(s).getUTCDate()}`
    default:
      return g.contributionDay >= 31 ? `${amount} on the last day of each month` : `${amount} on day ${g.contributionDay}${g.contributionDay > 28 ? ' (or the month’s last day)' : ''}`
  }
}

/** A scheduled instalment (by hand or automatic) — not a top-up or a withdrawal. */
/** The note older versions gave the "already saved" entry, before it was marked as the starting balance. */
export const OPENING_NOTE = 'Already saved when the goal was created'

/** A goal's starting balance: saved before it was added, so it counts towards the goal but is no month's saving. */
export const isOpening = (t: SavingsTransaction) => t.source === 'opening' || (t.type === 'contribution' && !t.source && t.note === OPENING_NOTE)

export const isInstalment = (t: SavingsTransaction, g: SavingsGoal) => t.goalId === g.id && t.type === 'contribution' && t.source !== 'top-up' && !isOpening(t)

/** The k-th instalment for the step-based schedules (weekly, fortnightly, quarterly). */
function nth(g: SavingsGoal, k: number): ISODate {
  const s = scheduleStart(g)
  const f = frequencyOf(g)
  if (f === 'weekly') return addDays(s, 7 * k)
  if (f === 'fortnightly') return addDays(s, 14 * k)
  return addMonths(s, 3 * k, parseISO(s).getUTCDate())
}

/** Every instalment date in [from, to]. */
export function instalmentDates(g: SavingsGoal, from: ISODate, to: ISODate, limit = 400): ISODate[] {
  const s = scheduleStart(g)
  const out: ISODate[] = []
  const f = frequencyOf(g)
  if (f === 'daily') {
    for (let d = from < s ? s : from; d <= to && out.length < limit; d = addDays(d, 1)) if (isWeekday(d)) out.push(d)
    return out
  }
  if (f === 'monthly') {
    for (let m = startOfMonth(from < s ? s : from); out.length < limit; m = addMonths(m, 1)) {
      const d = addMonths(m, 0, g.contributionDay)
      if (d > to) break
      if (d >= from && d >= s) out.push(d)
    }
    return out
  }
  for (let k = 0; k < 5000 && out.length < limit; k++) {
    const d = nth(g, k)
    if (d > to) break
    if (d >= from) out.push(d)
  }
  return out
}

/** One instalment period as the dashboard and reminders see it. A daily SIP is grouped by week. */
export interface InstalmentSlot {
  /** Stable key for the due item id: the month start, the week's Monday, or the instalment date. */
  key: ISODate
  dueDate: ISODate
  amount: number
  /** Instalments in the slot: more than 1 only for a daily SIP's week. */
  count: number
  /** The window a contribution has to fall in to count for this slot. */
  from: ISODate
  to: ISODate
  done: boolean
  doneOn?: ISODate
}

function slotAt(g: SavingsGoal, txs: SavingsTransaction[], at: ISODate, which: 0 | 1): InstalmentSlot | null {
  const f = frequencyOf(g)
  const contributions = txs.filter((t) => isInstalment(t, g))
  const finish = (key: ISODate, dueDate: ISODate, from: ISODate, to: ISODate, count: number): InstalmentSlot => {
    const inside = contributions.filter((t) => t.date >= from && t.date <= to)
    const amount = amountOn(g, dueDate) * count
    // A week of daily instalments counts as done once what was recorded covers it.
    const done = count > 1 ? inside.length >= count || inside.reduce((s, t) => s + t.amount, 0) >= amount : inside.length > 0
    return { key, dueDate, amount, count, from, to, done, doneOn: done ? inside.map((t) => t.date).sort().at(-1) : undefined }
  }

  if (f === 'monthly') {
    // Calendar months, as before frequencies existed, so existing due items keep their ids.
    const m = addMonths(startOfMonth(at), which)
    const done = contributions.find((t) => sameMonth(t.date, m))
    const due = addMonths(m, 0, g.contributionDay)
    return { key: m, dueDate: due, amount: amountOn(g, due), count: 1, from: m, to: addDays(addMonths(m, 1), -1), done: !!done, doneOn: done?.date }
  }

  if (f === 'daily') {
    let monday = addDays(mondayOf(at), 7 * which)
    // Skip weeks before the SIP starts.
    if (addDays(monday, 6) < scheduleStart(g)) monday = mondayOf(scheduleStart(g))
    const days = instalmentDates(g, monday, addDays(monday, 6))
    if (!days.length) return null
    return finish(monday, days[0], monday, addDays(monday, 6), days.length)
  }

  // Weekly, fortnightly, quarterly: each instalment owns the days nearer to it than to its neighbours,
  // so an instalment paid a little early or late still counts.
  let k = 0
  while (k < 5000 && nth(g, k + 1) <= at) k++
  // Past the halfway point to the next instalment, today belongs to the next one (matches `to` below).
  if (nth(g, k) <= at && diffDays(nth(g, k), at) >= Math.ceil(diffDays(nth(g, k), nth(g, k + 1)) / 2)) k++
  k += which
  const d = nth(g, k)
  const prev = k > 0 ? nth(g, k - 1) : addDays(d, -diffDays(d, nth(g, 1)))
  const next = nth(g, k + 1)
  const from = addDays(d, -Math.floor(diffDays(prev, d) / 2))
  const to = addDays(d, Math.ceil(diffDays(d, next) / 2) - 1)
  return finish(d, d, from, to, 1)
}

/** The current instalment, and the next one once the current is done (like a bill's next due date). */
export function instalmentSlots(g: SavingsGoal, txs: SavingsTransaction[], today: ISODate): InstalmentSlot[] {
  const cur = slotAt(g, txs, today, 0)
  if (!cur) return []
  if (!cur.done) return [cur]
  const next = slotAt(g, txs, today, 1)
  return next && next.key !== cur.key ? [cur, next] : [cur]
}

/** When the next unrecorded instalment falls. */
export function nextInstalment(g: SavingsGoal, txs: SavingsTransaction[], today: ISODate): ISODate {
  const slots = instalmentSlots(g, txs, today)
  return (slots.find((s) => !s.done) ?? slots.at(-1))?.dueDate ?? today
}

/** Instalments that fell due after the last recorded one, up to today — for "record them all". */
export function missedInstalments(g: SavingsGoal, txs: SavingsTransaction[], today: ISODate): ISODate[] {
  const last = txs
    .filter((t) => isInstalment(t, g))
    .map((t) => t.date)
    .sort()
    .at(-1)
  const from = last ? addDays(last, 1) : scheduleStart(g)
  return from > today ? [] : instalmentDates(g, from, today, 120)
}

/** "3 Feb" for one date, "3 Feb – 21 Feb" for a range. */
export const dateRange = (dates: ISODate[]) => (dates.length <= 1 ? dates.map(formatDate).join('') : `${formatDate(dates[0])} – ${formatDate(dates.at(-1)!)}`)

/** The days an instalment due on d covers: its month, its day (daily), or the days nearer to it than to its neighbours. */
function windowOf(g: SavingsGoal, d: ISODate): [ISODate, ISODate] {
  const f = frequencyOf(g)
  if (f === 'monthly') return [startOfMonth(d), addDays(addMonths(startOfMonth(d), 1), -1)]
  if (f === 'daily') return [d, d]
  const gap = f === 'weekly' ? 7 : f === 'fortnightly' ? 14 : diffDays(d, addMonths(d, 3))
  return [addDays(d, -Math.floor(gap / 2)), addDays(d, Math.ceil(gap / 2) - 1)]
}

export const autoInstalmentId = (goalId: string, date: ISODate) => `t_auto_${goalId}_${date}`

/**
 * Instalments an auto-debit SIP should record by itself: those due after `recordedThrough` (or today, for a SIP
 * that has none yet) up to today, skipping any already entered by hand. Ids are fixed per date, so two devices
 * recording at once write the same entries.
 */
export function autoInstalments(g: SavingsGoal, txs: SavingsTransaction[], today: ISODate): ISODate[] {
  if (g.kind !== 'sip' || !g.autoDebit || g.status !== 'active' || !(amountOn(g, today) > 0)) return []
  const from = g.recordedThrough ? addDays(g.recordedThrough, 1) : today
  if (from > today) return []
  const mine = txs.filter((t) => isInstalment(t, g))
  return instalmentDates(g, from, today, 400).filter((d) => {
    const [a, b] = windowOf(g, d)
    return !mine.some((t) => t.date >= a && t.date <= b) && !txs.some((t) => t.id === autoInstalmentId(g.id, d))
  })
}

/**
 * Splits a starting balance into monthly savings: `each` a month on the goal's day, ending with the
 * latest such day on or before `until`. The earliest month takes whatever is left over. Oldest first.
 */
export function spreadMonthly(amount: number, each: number, day: number, until: ISODate): { date: ISODate; amount: number }[] {
  if (!(amount > 0) || !(each > 0)) return []
  const n = Math.ceil(amount / each)
  const thisMonth = addMonths(startOfMonth(until), 0, day)
  const last = thisMonth <= until ? thisMonth : addMonths(startOfMonth(until), -1, day)
  return Array.from({ length: n }, (_, i) => ({
    date: addMonths(startOfMonth(last), i - n + 1, day),
    amount: i === 0 ? amount - each * (n - 1) : each,
  }))
}

/**
 * How many monthly savings are still to come up to the target date (inclusive): one on the goal's day in
 * each month. This month counts until its saving is recorded, even if its day has passed. Undefined for
 * goals without a target date or with a non-monthly schedule.
 */
export function savingsLeft(g: SavingsGoal, txs: SavingsTransaction[], today: ISODate): number | undefined {
  if (!g.targetDate || frequencyOf(g) !== 'monthly') return undefined
  const done = txs.some((t) => isInstalment(t, g) && sameMonth(t.date, today))
  const from = done ? addMonths(startOfMonth(today), 1) : startOfMonth(today)
  if (from > g.targetDate) return 0
  return instalmentDates({ ...g, startDate: from }, from, g.targetDate).length
}
