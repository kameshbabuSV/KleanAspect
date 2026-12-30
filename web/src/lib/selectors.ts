import { OCCURRENCE_WINDOW } from '../data/mock'
import { billCategoryName } from './plan'
import type {
  AppData,
  Bill,
  BillOccurrence,
  BillingCycle,
  CustomReminder,
  FuelLog,
  Id,
  ISODate,
  Payment,
  Recurrence,
  ReminderResolution,
  SavingsGoal,
  SavingsTransaction,
  Subscription,
} from '../types'
import { addDays, addMonths, diffDays, formatDate } from './dates'
import { documentTypeLabel, householdDocumentKindLabel, money, subscriptionCategoryLabel } from './format'
import { datesBetween, monthlyEquivalent, nextRenewal, nthDate, repeatText } from './recurrence'
import { frequencyOf, instalmentSlots, isInstalment, monthlyEquivalent as goalMonthly, savingsLeft } from './sip'

// ---------------------------------------------------------------------------
// Bills & occurrences
// ---------------------------------------------------------------------------

export type OccurrenceStatus = 'paid' | 'partial' | 'upcoming' | 'due-today' | 'overdue'

export interface OccurrenceView {
  occurrence: BillOccurrence
  bill: Bill
  paid: number
  remaining: number
  status: OccurrenceStatus
  isPartial: boolean
  payments: Payment[]
  lastPaidOn?: ISODate
}

export function paymentsByOccurrence(payments: Payment[]) {
  const map = new Map<Id, Payment[]>()
  for (const p of payments) {
    if (!p.occurrenceId) continue
    const list = map.get(p.occurrenceId) ?? []
    list.push(p)
    map.set(p.occurrenceId, list)
  }
  return map
}

export function viewOccurrence(occ: BillOccurrence, bill: Bill, pays: Payment[], today: ISODate): OccurrenceView {
  const paid = pays.reduce((s, p) => s + p.amount, 0)
  const remaining = Math.max(occ.amountDue - paid, 0)
  const isPartial = paid > 0 && remaining > 0
  let status: OccurrenceStatus
  if (remaining === 0) status = 'paid'
  else if (occ.dueDate < today) status = 'overdue'
  else if (occ.dueDate === today) status = 'due-today'
  else status = isPartial ? 'partial' : 'upcoming'
  const lastPaidOn = pays.map((p) => p.paidOn).sort().at(-1)
  return { occurrence: occ, bill, paid, remaining, status, isPartial, payments: pays, lastPaidOn }
}

export function allOccurrenceViews(data: AppData, today: ISODate): OccurrenceView[] {
  const billMap = new Map(data.bills.map((b) => [b.id, b]))
  const byOcc = paymentsByOccurrence(data.payments)
  const out: OccurrenceView[] = []
  for (const o of data.occurrences) {
    const bill = billMap.get(o.billId)
    if (!bill) continue
    out.push(viewOccurrence(o, bill, byOcc.get(o.id) ?? [], today))
  }
  return out.sort((a, b) => a.occurrence.dueDate.localeCompare(b.occurrence.dueDate))
}

/** Next unpaid occurrence (or overdue) of a bill. */
export function nextDueFor(billId: Id, views: OccurrenceView[]): OccurrenceView | undefined {
  return views.find((v) => v.bill.id === billId && v.status !== 'paid')
}

/** How far back a bill's past due dates go when it is added (or its first due date is moved earlier). */
export const PAST_MONTHS = 12

/** The earliest past due date a bill can be given: 12 months before today. */
export const pastLimit = (today: ISODate) => addMonths(today, -PAST_MONTHS)

/**
 * The due dates before today that a bill gets when it is added, or (with `previousStart`) when its first
 * due date is moved earlier: from the first due date, at most 12 months back, and for a move only those
 * before the old first due date.
 */
export function pastDueDates(rule: Recurrence, today: ISODate, previousStart?: ISODate): ISODate[] {
  if (previousStart !== undefined && rule.startDate >= previousStart) return []
  const before = previousStart !== undefined && previousStart < today ? previousStart : today
  return datesBetween(rule, pastLimit(today), addDays(before, -1))
}

/**
 * A new subscription whose renewal date is in the past: the renewals before today (at most 12 months back)
 * and the first one from today on, which becomes its next renewal once the past ones are recorded as paid.
 */
export function pastRenewals(first: ISODate, cycle: BillingCycle, today: ISODate): { dates: ISODate[]; next: ISODate } {
  const limit = pastLimit(today)
  const dates: ISODate[] = []
  let d = first
  for (let i = 0; d < today && i < 400; i++) {
    if (d >= limit) dates.push(d)
    d = nextRenewal(d, cycle)
  }
  return { dates, next: d }
}

/**
 * Re-materialises a bill's occurrences after it is created or edited.
 * History is never rewritten: past occurrences, anything with a payment and
 * one-off exceptions are kept; future unpaid occurrences follow the new rule.
 * Past due dates: a new bill gets every one from its first due date (at most 12 months back), so a
 * new user can record last month's bills. An edit that moves the first due date earlier adds the
 * past ones before the old first due date (never between, where the old history already is).
 */
export function syncOccurrences(
  bill: Bill,
  existing: BillOccurrence[],
  payments: Payment[],
  today: ISODate,
  isNew: boolean,
  previousStart?: ISODate,
): BillOccurrence[] {
  const paidOcc = new Set(payments.filter((p) => p.itemId === bill.id).map((p) => p.occurrenceId))
  const keep = existing.filter((o) => o.dueDate < today || paidOcc.has(o.id) || o.isException)
  if (bill.status !== 'active') return keep

  const past = isNew ? pastDueDates(bill.recurrence, today) : previousStart ? pastDueDates(bill.recurrence, today, previousStart) : []
  const dates = [...past, ...datesBetween(bill.recurrence, today, addDays(today, OCCURRENCE_WINDOW.futureDays))]
  const taken = new Set(keep.map((o) => o.id))
  const fresh: BillOccurrence[] = dates
    .filter((d) => !taken.has(`${bill.id}_${d}`))
    .map((d) => ({
      id: `${bill.id}_${d}`,
      billId: bill.id,
      dueDate: d,
      amountDue: bill.amount,
      estimated: bill.amountType === 'variable',
      isException: false,
    }))
  return [...keep, ...fresh].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}

export interface MonthlyCommitments {
  bills: number
  subscriptions: number
  savings: number
  /** Average monthly fuel + servicing over the last 90 days. */
  vehicles: number
  total: number
}

/**
 * What the household commits to each month: bills, subscriptions, planned savings
 * and vehicle running costs. Pass `responsibleUserId` to count only one person's items.
 * Used by both the dashboard and the Household page so the figures always match.
 */
export function monthlyCommitments(data: AppData, today: ISODate, responsibleUserId?: Id): MonthlyCommitments {
  const mine = (r: { responsibleUserId: Id }) => !responsibleUserId || r.responsibleUserId === responsibleUserId
  const since = addDays(today, -90)
  const vehicleIds = new Set(data.vehicles.filter(mine).map((v) => v.id))
  const bills = data.bills.filter((b) => b.status === 'active' && mine(b)).reduce((s, b) => s + billMonthlyEquivalent(b), 0)
  const subscriptions = data.subscriptions.filter((x) => x.status === 'active' && mine(x)).reduce((s, x) => s + subscriptionMonthly(x), 0)
  const savings = data.savingsGoals.filter((g) => g.status === 'active' && mine(g)).reduce((s, g) => s + goalMonthly(g), 0)
  const vehicleSpend =
    data.fuelLogs.filter((f) => vehicleIds.has(f.vehicleId) && f.date > since && f.date <= today).reduce((s, f) => s + f.totalCost, 0) +
    data.maintenance.filter((m) => vehicleIds.has(m.vehicleId) && m.date > since && m.date <= today).reduce((s, m) => s + m.cost, 0)
  const vehicles = vehicleSpend / 3
  return { bills, subscriptions, savings, vehicles, total: bills + subscriptions + savings + vehicles }
}

export function billMonthlyEquivalent(bill: Bill) {
  return monthlyEquivalent(bill.amount, bill.recurrence.frequency, bill.recurrence.intervalDays)
}

export function subscriptionMonthly(sub: Subscription) {
  return monthlyEquivalent(sub.price, sub.billingCycle)
}

// ---------------------------------------------------------------------------
// Unified "due items" — the single feed behind the dashboard timeline and the
// reminder centre. Each record stays in its own module; this is only a view.
// ---------------------------------------------------------------------------

export type ModuleKey = 'bills' | 'subscriptions' | 'vehicles' | 'savings' | 'documents' | 'reminders'

export interface DueItem {
  id: string
  module: ModuleKey
  title: string
  subtitle: string
  dueDate: ISODate
  amount?: number
  done: boolean
  doneOn?: ISODate
  href: string
  responsibleUserId?: Id
  reminderDays: number[]
  isImportant?: boolean
  occurrence?: OccurrenceView
  subscription?: Subscription
}

/**
 * A personal reminder's dates: once ("custom:id"), or for a repeating one each date in the last 60 days, today's,
 * and the next one after today ("custom:id:2027-01-05"). The server's ReminderPlanner.CustomDates does the same.
 */
export function customReminderDates(c: CustomReminder, today: ISODate): { id: string; date: ISODate }[] {
  if (!c.repeat || c.repeat === 'one-time') return [{ id: `custom:${c.id}`, date: c.date }]
  const out: { id: string; date: ISODate }[] = []
  const from = addDays(today, -60)
  for (let k = 0; k < 2000; k++) {
    const d = nthDate({ frequency: c.repeat, startDate: c.date, intervalDays: 30 }, k)
    if (d >= from) out.push({ id: `custom:${c.id}:${d}`, date: d })
    // Today's date and the next one after it, so the next shows as soon as today's is done.
    if (d > today) break
  }
  return out
}

export function dueItems(data: AppData, today: ISODate): DueItem[] {
  const items: DueItem[] = []
  const horizon = addDays(today, 120)

  // Bills
  for (const v of allOccurrenceViews(data, today)) {
    if (v.bill.status === 'archived') continue
    if (v.occurrence.dueDate > horizon || v.occurrence.dueDate < addDays(today, -60)) continue
    items.push({
      id: `bill:${v.occurrence.id}`,
      module: 'bills',
      title: v.bill.name,
      subtitle: billCategoryName(data, v.bill) + (v.occurrence.estimated ? ' · estimated' : '') + (v.isPartial ? ` · ${money(v.paid)} paid` : ''),
      dueDate: v.occurrence.dueDate,
      amount: v.status === 'paid' ? v.occurrence.amountDue : v.remaining,
      done: v.status === 'paid',
      doneOn: v.lastPaidOn,
      href: `/bills/${v.bill.id}`,
      responsibleUserId: v.bill.responsibleUserId,
      reminderDays: v.bill.reminderDaysBefore,
      isImportant: v.occurrence.amountDue >= data.settings.importantThreshold,
      occurrence: v,
    })
  }

  // Subscriptions — renewals and trial expiries
  for (const s of data.subscriptions) {
    if (s.status !== 'active') continue
    const isTrial = !!s.trialEndsOn && s.trialEndsOn >= addDays(today, -30)
    items.push({
      id: `sub:${s.id}:${s.nextRenewalDate}`,
      module: 'subscriptions',
      title: isTrial ? `${s.name} trial ends` : `${s.name} renews`,
      subtitle: isTrial ? `Then ${money(s.price)} — cancel if not needed` : subscriptionCategoryLabel[s.category] + (s.autoRenew === 'yes' ? ' · auto-renews' : ''),
      dueDate: s.nextRenewalDate,
      amount: s.price,
      done: false,
      href: `/subscriptions/${s.id}`,
      responsibleUserId: s.responsibleUserId,
      reminderDays: s.reminderDaysBefore,
      subscription: s,
    })
  }

  // Vehicles — document expiries and next service
  const vehicleName = new Map(data.vehicles.map((v) => [v.id, v]))
  for (const doc of data.vehicleDocuments) {
    if (doc.expiresOn > horizon) continue
    const v = vehicleName.get(doc.vehicleId)
    items.push({
      id: `doc:${doc.id}:${doc.expiresOn}`,
      module: 'vehicles',
      title: `${documentTypeLabel[doc.type]} ${doc.expiresOn < today ? 'expired' : 'expires'}`,
      subtitle: `${v?.name ?? 'Vehicle'} · ${v?.registration ?? ''}`,
      dueDate: doc.expiresOn,
      done: false,
      href: `/vehicles?v=${doc.vehicleId}`,
      responsibleUserId: v?.responsibleUserId,
      reminderDays: [30, 7],
    })
  }
  for (const v of data.vehicles) {
    const latest = data.maintenance
      .filter((m) => m.vehicleId === v.id && m.nextDueDate)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1)
    if (!latest?.nextDueDate || latest.nextDueDate > horizon) continue
    items.push({
      id: `svc:${latest.id}`,
      module: 'vehicles',
      title: 'Service due',
      subtitle: latest.nextDueOdometer ? `${v.name} · or at ${latest.nextDueOdometer.toLocaleString('en-IN')} km` : v.name,
      dueDate: latest.nextDueDate,
      done: false,
      href: `/vehicles?v=${v.id}`,
      responsibleUserId: v.responsibleUserId,
      reminderDays: [7],
    })
  }

  // Savings — the current instalment of each goal or SIP (daily SIPs grouped by week)
  for (const g of data.savingsGoals) {
    if (g.status !== 'active') continue
    const daily = frequencyOf(g) === 'daily'
    for (const slot of instalmentSlots(g, data.savingsTransactions, today)) {
      const each = daily ? `${slot.count} × ${money(g.plannedMonthly)}` : money(slot.amount)
      const when = daily ? 'this week' : frequencyOf(g) === 'monthly' ? 'this month' : formatDate(slot.dueDate)
      items.push({
        id: `save:${g.id}:${slot.key}`,
        module: 'savings',
        title: isSip(g) ? `${g.name} SIP ${g.autoDebit ? 'auto-debit' : 'instalment'}${daily ? 's' : ''}` : `Contribute to ${g.name}`,
        subtitle: isSip(g)
          ? g.autoDebit
            ? `Keep ${money(slot.amount)} in the account${daily ? ` (${each})` : ''}`
            : `Invest ${each} ${when}`
          : `Planned ${money(slot.amount)} ${when}`,
        dueDate: slot.dueDate,
        amount: slot.amount,
        done: slot.done,
        doneOn: slot.doneOn,
        href: `/savings?g=${g.id}`,
        responsibleUserId: g.responsibleUserId,
        reminderDays: daily ? [0] : [2],
      })
    }
  }

  // Documents — passports, policies, warranties… that expire
  for (const doc of data.documents) {
    if (!doc.expiresOn || doc.expiresOn > horizon) continue
    const holder = doc.holderUserId ? data.users.find((u) => u.id === doc.holderUserId)?.name.split(' ')[0] : data.dependents?.find((d) => d.id === doc.forDependentId)?.name
    items.push({
      id: `hdoc:${doc.id}:${doc.expiresOn}`,
      module: 'documents',
      title: `${doc.title} ${doc.expiresOn < today ? 'expired' : 'expires'}`,
      subtitle: [householdDocumentKindLabel[doc.kind], holder].filter(Boolean).join(' · '),
      dueDate: doc.expiresOn,
      done: false,
      href: `/documents?d=${doc.id}`,
      responsibleUserId: doc.holderUserId ?? doc.ownerUserId,
      reminderDays: doc.reminderDaysBefore,
    })
  }

  // Custom reminders
  for (const c of data.customReminders) {
    const about = c.forDependentId ? data.dependents?.find((d) => d.id === c.forDependentId)?.name : undefined
    const repeats = c.repeat && c.repeat !== 'one-time' ? repeatText(c.repeat) : undefined
    for (const { id, date } of customReminderDates(c, today)) {
      items.push({
        id,
        module: 'reminders',
        title: c.title,
        subtitle: [c.notes ?? 'Personal reminder', about && `For ${about}`, repeats && `Repeats ${repeats.toLowerCase()}`].filter(Boolean).join(' · '),
        dueDate: date,
        done: false,
        href: '/reminders',
        responsibleUserId: c.ownerUserId,
        reminderDays: [0],
      })
    }
  }

  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}

// ---------------------------------------------------------------------------
// Reminder centre
// ---------------------------------------------------------------------------

export type ReminderView = 'today' | 'upcoming' | 'overdue' | 'completed' | 'dismissed'

export interface ReminderItem extends DueItem {
  view: ReminderView
  /** Dates the reminder fires (due date minus each offset, plus the due date). */
  fireDates: ISODate[]
  resolution?: ReminderResolution
}

export function reminderItems(
  items: DueItem[],
  resolutions: Record<string, ReminderResolution>,
  today: ISODate,
): ReminderItem[] {
  const out: ReminderItem[] = []
  for (const item of items) {
    const fireDates = [...new Set([...item.reminderDays.map((n) => addDays(item.dueDate, -n)), item.dueDate])].sort()
    const resolution = resolutions[item.id]
    let view: ReminderView
    if (resolution) view = resolution
    else if (item.done) view = 'completed'
    else if (item.dueDate < today) view = 'overdue'
    else if (fireDates[0] <= today) view = 'today'
    else view = 'upcoming'

    // Keep the centre focused: recent completions and the next 60 days only.
    if (view === 'completed' && !resolution && diffDays(item.doneOn ?? item.dueDate, today) > 30) continue
    if (view === 'upcoming' && diffDays(today, item.dueDate) > 60) continue
    out.push({ ...item, view, fireDates, resolution })
  }
  return out
}

// ---------------------------------------------------------------------------
// Savings & vehicles
// ---------------------------------------------------------------------------

export const isSip = (g: SavingsGoal) => g.kind === 'sip'

export interface SipSummary {
  invested: number
  /** Latest value the user entered, or the invested amount if they haven't. */
  value: number
  gain: number
  gainPercent: number
  instalments: number
  hasValue: boolean
}

export function sipSummary(goal: SavingsGoal, txs: SavingsTransaction[]): SipSummary {
  const invested = goalSaved(goal.id, txs)
  const value = goal.currentValue ?? invested
  const gain = value - invested
  return {
    invested,
    value,
    gain,
    gainPercent: invested > 0 ? (gain / invested) * 100 : 0,
    instalments: txs.filter((t) => isInstalment(t, goal)).length,
    hasValue: goal.currentValue !== undefined,
  }
}

export function goalSaved(goalId: Id, txs: SavingsTransaction[]) {
  return txs
    .filter((t) => t.goalId === goalId)
    .reduce((s, t) => s + (t.type === 'contribution' ? t.amount : -t.amount), 0)
}

export interface GoalProgress {
  saved: number
  remaining: number
  percent: number
  monthsLeft?: number
  requiredMonthly?: number
  onTrack?: boolean
}

export function goalProgress(goal: SavingsGoal, txs: SavingsTransaction[], today: ISODate): GoalProgress {
  const saved = goalSaved(goal.id, txs)
  const remaining = Math.max(goal.targetAmount - saved, 0)
  const percent = goal.targetAmount > 0 ? Math.min((saved / goal.targetAmount) * 100, 100) : 0
  if (!goal.targetDate || remaining === 0) return { saved, remaining, percent }
  // Count the savings actually left (31 Dec, 31 Jan … 30 Apr), not days ÷ an average month.
  const monthsLeft = Math.max(savingsLeft(goal, txs, today) ?? Math.ceil(diffDays(today, goal.targetDate) / 30.44), 1)
  const requiredMonthly = remaining / monthsLeft
  return { saved, remaining, percent, monthsLeft, requiredMonthly, onTrack: goalMonthly(goal) >= requiredMonthly }
}

/** Mileage from consecutive full-tank fills (partial fills are added to the next full fill). */
/** km per litre (or kWh) between full fills. Only fills with litres and an odometer reading count; undefined until there are enough. */
export function averageMileage(all: FuelLog[]): number | undefined {
  const logs = all.filter((f): f is FuelLog & { odometer: number; litres: number } => f.odometer != null && f.odometer > 0 && f.litres != null && f.litres > 0)
  const sorted = [...logs].sort((a, b) => a.odometer - b.odometer)
  let distance = 0
  let litres = 0
  let lastFull: (typeof logs)[number] | undefined
  let pending = 0
  for (const log of sorted) {
    if (!lastFull) {
      if (log.fullTank) lastFull = log
      continue
    }
    pending += log.litres
    if (log.fullTank) {
      distance += log.odometer - lastFull.odometer
      litres += pending
      pending = 0
      lastFull = log
    }
  }
  return litres > 0 ? distance / litres : undefined
}

/**
 * Bill payments made this month for a due date in a later month (January's fees paid on 30 Dec). They count as
 * money paid this month, but not among this month's bills, so the two figures say why they differ.
 */
export function paidEarly(data: AppData, today: ISODate, onlyUserId?: Id): { amount: number; dueMonth?: ISODate } {
  const due = new Map(data.occurrences.map((o) => [o.id, o.dueDate]))
  const month = today.slice(0, 7)
  let amount = 0
  let dueMonth: ISODate | undefined
  for (const p of data.payments) {
    if (p.itemKind !== 'bill' || !p.occurrenceId || p.paidOn.slice(0, 7) !== month || (onlyUserId && p.paidByUserId !== onlyUserId)) continue
    const d = due.get(p.occurrenceId)
    if (!d || d.slice(0, 7) <= month) continue
    amount += p.amount
    if (!dueMonth || d < dueMonth) dueMonth = d
  }
  return { amount, dueMonth }
}
