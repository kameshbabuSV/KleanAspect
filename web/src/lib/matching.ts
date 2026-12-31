import type { AppData, Bill, Id, ISODate, Payment, Subscription, UpiTransaction } from '../types'
import { addDays } from './dates'
import { allOccurrenceViews, type OccurrenceView } from './selectors'
import { everydaySpending } from './upi'

// Suggests which imported UPI payments paid a bill or a subscription, so they can be marked paid in one tap.
// A suggestion needs a close amount and a date near the due date; a name or UPI ID match makes it stronger.
// Nothing is changed until the person accepts it.

export type MatchTarget =
  | { kind: 'bill'; occurrenceId: Id; bill: Bill; view: OccurrenceView; dueDate: ISODate; expected: number }
  | { kind: 'subscription'; subscriptionId: Id; sub: Subscription; dueDate: ISODate; expected: number }

export interface MatchSuggestion {
  tx: UpiTransaction
  /** What it's suggested for. With more than one option, the oldest unpaid month (nothing is assumed: the person picks). */
  target: MatchTarget
  /**
   * Every unpaid month of the same bill it could be for, oldest first (just `target` when only one fits).
   * More than one: paid on 31 Dec with December and January both open, it's December late or January early.
   */
  options: MatchTarget[]
  score: number
  reasons: string[]
}

/** True when the payment could be for more than one month of the bill, so the person says which. */
export const needsMonthChoice = (m: MatchSuggestion) => m.options.length > 1

/** An amount this big that matches a bill exactly is suggested anywhere around its due date. */
const BIG_EXACT = 1000

/** Paid up to this many days before the due date … */
const EARLY_DAYS = 25
/** … or this many after it. */
const LATE_DAYS = 20

const STOP = new Set(['THE', 'AND', 'BILL', 'BILLS', 'PAYMENT', 'MONTHLY', 'PLAN', 'FEE', 'FEES', 'RENT', 'EMI', 'LOAN', 'CARD', 'PVT', 'LTD', 'INDIA', 'PREMIUM'])

function words(text: string) {
  return text
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w))
}

const daysBetween = (a: ISODate, b: ISODate) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000)

/** An overdue bill month can be paid this late (catching up on a bill weeks or months behind). */
const OVERDUE_DAYS = 120

function scoreFor(tx: UpiTransaction, name: string, expected: number, dueDate: ISODate, variable: boolean, payeeUpiId?: string, overdue = false) {
  const reasons: string[] = []
  let score = 0
  const gap = daysBetween(tx.date, dueDate)
  if (gap < -EARLY_DAYS || gap > (overdue ? OVERDUE_DAYS : LATE_DAYS)) return null

  const diff = Math.abs(tx.amount - expected)
  const exact = diff <= Math.max(1, expected * 0.005)
  const close = diff <= expected * (variable ? 0.3 : 0.05)
  const text = `${tx.merchantRaw} ${tx.merchantNormalised}`.toUpperCase()
  const upiHit = !!payeeUpiId && text.includes(payeeUpiId.toUpperCase())
  const nameHit = words(name).some((w) => text.includes(w))

  const hit = (points: number, reason: string) => {
    score += points
    reasons.push(reason)
  }
  if (upiHit) hit(4, 'paid to its UPI ID')
  if (nameHit) hit(2, 'name matches')
  if (exact) hit(3, 'same amount')
  else if (close) hit(1, 'similar amount')
  else if (!upiHit) return null
  if (Math.abs(gap) <= 5) hit(1, gap === 0 ? 'on the due date' : 'near the due date')
  // An exact small amount on its own is a weak hint (₹499 could be anything), so it needs the date to be close too.
  // An exact big one (₹25,000 to whoever) anywhere around the due date is enough.
  if (score < 4 && !(exact && expected >= BIG_EXACT)) return null
  return { score, reasons }
}

export function findMatches(data: AppData, today: ISODate): MatchSuggestion[] {
  const txs = data.upiTransactions.filter(
    (t) => t.direction === 'debit' && !t.linkedPaymentId && !t.matchDismissed && t.reviewStatus !== 'excluded' && t.date >= addDays(today, -120),
  )
  if (!txs.length) return []

  const targets = openTargets(data, today)

  const all: Omit<MatchSuggestion, 'options'>[] = []
  for (const tx of txs) {
    for (const target of targets) {
      // A bill month still unpaid can be paid long after its due date (an overdue one being caught up on).
      const r =
        target.kind === 'bill'
          ? scoreFor(tx, target.bill.name, target.expected, target.dueDate, target.bill.amountType === 'variable' || target.view.occurrence.estimated, target.bill.payeeUpiId, true)
          : scoreFor(tx, target.sub.name, target.expected, target.dueDate, false)
      if (r) all.push({ tx, target, ...r })
    }
  }

  // Best pairs first; each payment and each bill period is used once. When other months of the same bill fit the
  // payment too, they're all offered, oldest first, and the oldest is held for it until the person picks.
  all.sort((a, b) => b.score - a.score || Math.abs(daysBetween(a.tx.date, a.target.dueDate)) - Math.abs(daysBetween(b.tx.date, b.target.dueDate)))
  const usedTx = new Set<Id>()
  const usedTarget = new Set<string>()
  const out: MatchSuggestion[] = []
  for (const m of all) {
    if (usedTx.has(m.tx.id) || usedTarget.has(targetKey(m.target))) continue
    const sameBill = (t: MatchTarget) => m.target.kind === 'bill' && t.kind === 'bill' && t.bill.id === m.target.bill.id
    const options = all
      .filter((x) => x.tx.id === m.tx.id && sameBill(x.target) && !usedTarget.has(targetKey(x.target)))
      .map((x) => x.target)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    const target = options[0] ?? m.target
    usedTx.add(m.tx.id)
    usedTarget.add(targetKey(target))
    out.push({ ...m, target, options: options.length ? options : [m.target] })
  }
  return out.sort((a, b) => b.tx.date.localeCompare(a.tx.date))
}

/** Bill periods still to pay, and active subscriptions' next renewals: what a UPI payment can pay. */
function openTargets(data: AppData, today: ISODate): MatchTarget[] {
  const targets: MatchTarget[] = []
  for (const v of allOccurrenceViews(data, today)) {
    if (v.status === 'paid' || v.remaining <= 0 || v.bill.status === 'archived') continue
    targets.push({ kind: 'bill', occurrenceId: v.occurrence.id, bill: v.bill, view: v, dueDate: v.occurrence.dueDate, expected: v.remaining })
  }
  for (const s of data.subscriptions) {
    if (s.status !== 'active') continue
    targets.push({ kind: 'subscription', subscriptionId: s.id, sub: s, dueDate: s.nextRenewalDate, expected: s.price })
  }
  return targets
}

/** How far apart a UPI payment and a bill's due date can be to be offered for linking by hand. */
const PICK_DAYS = 62
/** … and how far ahead of its due date (next month's, paid early). */
const PICK_AHEAD_DAYS = EARLY_DAYS

const closeness = (amount: number, expected: number, gap: number) => Math.abs(amount - expected) / Math.max(expected, 1) + Math.abs(gap) / 1000

/**
 * "This paid a bill…": what a UPI payment can be linked to by hand, closest amount first. Unpaid bill periods
 * and subscription renewals (linking records the payment), and payments already recorded with no UPI payment.
 */
export function billChoicesFor(data: AppData, today: ISODate, tx: UpiTransaction): { unpaid: MatchTarget[]; recorded: RecordedMatch[] } {
  // Closest amount first; months of the same bill oldest first (the oldest unpaid one is usually what's being paid).
  const amountGap = (t: MatchTarget) => Math.round((Math.abs(tx.amount - t.expected) / Math.max(t.expected, 1)) * 1000)
  const unpaid = openTargets(data, today)
    .filter((t) => {
      // Up to about a month early (next month's bill paid ahead), and back as far as an overdue month can go.
      const gap = daysBetween(tx.date, t.dueDate)
      return gap >= -PICK_AHEAD_DAYS && gap <= (t.kind === 'bill' ? OVERDUE_DAYS : PICK_DAYS)
    })
    .sort((a, b) => amountGap(a) - amountGap(b) || a.dueDate.localeCompare(b.dueDate))
  const linked = new Set(data.upiTransactions.map((t) => t.linkedPaymentId).filter(Boolean))
  const bills = new Map(data.bills.map((b) => [b.id, b]))
  const subs = new Map(data.subscriptions.map((s) => [s.id, s]))
  const recorded = data.payments
    .filter((p) => !linked.has(p.id) && Math.abs(daysBetween(tx.date, p.paidOn)) <= 31)
    .sort((a, b) => closeness(tx.amount, a.amount, daysBetween(tx.date, a.paidOn)) - closeness(tx.amount, b.amount, daysBetween(tx.date, b.paidOn)))
    .map((p) => ({ payment: p, name: (p.itemKind === 'bill' ? bills.get(p.itemId)?.name : subs.get(p.itemId)?.name) ?? 'Deleted item', reasons: [] }))
  return { unpaid, recorded }
}

/** "Paid with which UPI payment?" in a bill's pay form: imported payments around its due date, closest amount first. */
export function upiChoicesFor(data: AppData, dueDate: ISODate, expected: number): UpiTransaction[] {
  return data.upiTransactions
    .filter((t) => t.direction === 'debit' && !t.linkedPaymentId && t.reviewStatus !== 'excluded')
    .filter((t) => { const gap = daysBetween(t.date, dueDate); return gap >= -EARLY_DAYS - 10 && gap <= LATE_DAYS + 10 })
    .sort((a, b) => closeness(a.amount, expected, daysBetween(a.date, dueDate)) - closeness(b.amount, expected, daysBetween(b.date, dueDate)))
    .slice(0, 20)
}

/** The payee's UPI ID in a statement line ("UPI/DR/…/MEMBER A/SBIN/membera@oksbi/…"), if there is one. */
export function upiIdIn(text: string): string | undefined {
  return text.match(/[a-z0-9._-]{2,}@[a-z][a-z0-9-]{1,}/i)?.[0].toLowerCase()
}

export const targetKey = (t: MatchTarget) => (t.kind === 'bill' ? `b:${t.occurrenceId}` : `s:${t.subscriptionId}`)
export const targetName = (t: MatchTarget) => (t.kind === 'bill' ? t.bill.name : t.sub.name)

export interface DoubleCount {
  tx: UpiTransaction
  payment: Payment
  /** The bill or subscription the payment was recorded on. */
  name: string
  reasons: string[]
}

/** A recorded payment and the same money on a UPI statement are at most this many days apart … */
const SAME_PAYMENT_DAYS = 10
/** … and an amount this big that matches exactly is a strong enough sign on its own (₹199 could be anything). */
const BIG_AMOUNT = 500

/** A UPI payment, imported or about to be. `key` is its id, or the import row's key. */
export interface UpiLike {
  key: string
  date: ISODate
  amount: number
  merchantRaw: string
  merchantNormalised: string
}

export interface RecordedMatch {
  payment: Payment
  /** The bill or subscription the payment was recorded on. */
  name: string
  reasons: string[]
}

/**
 * The bill or subscription payment already recorded for each of these UPI payments, if any: the same money
 * that would otherwise count twice (once as the bill, once as UPI spending). Each payment is used once, and
 * payments already linked to a UPI payment are left out. A match needs the same amount (or a payment to the
 * bill's UPI ID) within 10 days of the payment, or around the bill's due date.
 */
export function recordedPaymentsFor(data: Pick<AppData, 'payments' | 'bills' | 'subscriptions' | 'occurrences' | 'upiTransactions'>, txs: UpiLike[]): Map<string, RecordedMatch> {
  const linked = new Set(data.upiTransactions.map((t) => t.linkedPaymentId).filter(Boolean))
  const bills = new Map(data.bills.map((b) => [b.id, b]))
  const subs = new Map(data.subscriptions.map((s) => [s.id, s]))
  const occurrences = new Map(data.occurrences.map((o) => [o.id, o]))
  const payments = data.payments.filter((p) => !linked.has(p.id))
  const all: (RecordedMatch & { key: string; score: number; gap: number })[] = []
  for (const tx of txs) {
    const text = `${tx.merchantRaw} ${tx.merchantNormalised}`.toUpperCase()
    for (const p of payments) {
      const gap = Math.abs(daysBetween(tx.date, p.paidOn))
      const due = p.occurrenceId ? occurrences.get(p.occurrenceId)?.dueDate : undefined
      const dueGap = due ? daysBetween(tx.date, due) : undefined
      const nearDue = dueGap !== undefined && dueGap >= -EARLY_DAYS && dueGap <= LATE_DAYS
      if (gap > SAME_PAYMENT_DAYS && !nearDue) continue
      const bill = p.itemKind === 'bill' ? bills.get(p.itemId) : undefined
      const sub = p.itemKind === 'subscription' ? subs.get(p.itemId) : undefined
      const name = bill?.name ?? sub?.name ?? 'Deleted item'
      const exact = Math.abs(tx.amount - p.amount) <= Math.max(1, p.amount * 0.005)
      const upiHit = !!bill?.payeeUpiId && text.includes(bill.payeeUpiId.toUpperCase())
      const nameHit = words(name).some((w) => text.includes(w))
      if (!exact && !upiHit) continue
      // A small exact amount needs something more: the bill's name, its UPI ID or the same few days.
      if (!upiHit && !nameHit && tx.amount < BIG_AMOUNT && gap > 2) continue
      const reasons: string[] = []
      let score = 0
      const hit = (points: number, reason: string) => {
        score += points
        reasons.push(reason)
      }
      if (upiHit) hit(4, 'paid to its UPI ID')
      if (nameHit) hit(2, 'name matches')
      if (exact) hit(3, 'same amount')
      if (gap <= 3) hit(1, gap === 0 ? 'same day' : 'a few days apart')
      else if (nearDue) hit(0, 'around its due date')
      all.push({ key: tx.key, payment: p, name, reasons, score, gap })
    }
  }
  all.sort((a, b) => b.score - a.score || a.gap - b.gap)
  const usedPayment = new Set<Id>()
  const out = new Map<string, RecordedMatch>()
  for (const m of all) {
    if (out.has(m.key) || usedPayment.has(m.payment.id)) continue
    usedPayment.add(m.payment.id)
    out.set(m.key, { payment: m.payment, name: m.name, reasons: m.reasons })
  }
  return out
}

/**
 * UPI payments in a month that look like a bill or subscription payment already recorded by hand, so the same
 * money counts twice: once as the bill, once as UPI spending. Nothing changes until someone says they're the same.
 */
export function findDoubleCounts(data: AppData, month: string): DoubleCount[] {
  const txs = data.upiTransactions.filter((t) => t.date.startsWith(month) && everydaySpending(t) && !t.matchDismissed)
  const byId = new Map(txs.map((t) => [t.id, t]))
  const found = recordedPaymentsFor(data, txs.map((t) => ({ ...t, key: t.id })))
  return [...found].map(([id, m]) => ({ tx: byId.get(id)!, ...m })).sort((a, b) => b.tx.date.localeCompare(a.tx.date))
}
