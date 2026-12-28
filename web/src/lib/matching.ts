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
  target: MatchTarget
  score: number
  reasons: string[]
}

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

function scoreFor(tx: UpiTransaction, name: string, expected: number, dueDate: ISODate, variable: boolean, payeeUpiId?: string) {
  const reasons: string[] = []
  let score = 0
  const gap = daysBetween(tx.date, dueDate)
  if (gap < -EARLY_DAYS || gap > LATE_DAYS) return null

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
  // An exact amount on its own is a weak hint (₹499 could be anything), so it needs the date to be close too.
  if (score < 4) return null
  return { score, reasons }
}

export function findMatches(data: AppData, today: ISODate): MatchSuggestion[] {
  const txs = data.upiTransactions.filter(
    (t) => t.direction === 'debit' && !t.linkedPaymentId && !t.matchDismissed && t.reviewStatus !== 'excluded' && t.date >= addDays(today, -120),
  )
  if (!txs.length) return []

  const targets: MatchTarget[] = []
  for (const v of allOccurrenceViews(data, today)) {
    if (v.status === 'paid' || v.remaining <= 0 || v.bill.status === 'archived') continue
    targets.push({ kind: 'bill', occurrenceId: v.occurrence.id, bill: v.bill, view: v, dueDate: v.occurrence.dueDate, expected: v.remaining })
  }
  for (const s of data.subscriptions) {
    if (s.status !== 'active') continue
    targets.push({ kind: 'subscription', subscriptionId: s.id, sub: s, dueDate: s.nextRenewalDate, expected: s.price })
  }

  const all: MatchSuggestion[] = []
  for (const tx of txs) {
    for (const target of targets) {
      const r =
        target.kind === 'bill'
          ? scoreFor(tx, target.bill.name, target.expected, target.dueDate, target.bill.amountType === 'variable' || target.view.occurrence.estimated, target.bill.payeeUpiId)
          : scoreFor(tx, target.sub.name, target.expected, target.dueDate, false)
      if (r) all.push({ tx, target, ...r })
    }
  }

  // Best pairs first; each payment and each bill period is used once.
  all.sort((a, b) => b.score - a.score || Math.abs(daysBetween(a.tx.date, a.target.dueDate)) - Math.abs(daysBetween(b.tx.date, b.target.dueDate)))
  const usedTx = new Set<Id>()
  const usedTarget = new Set<string>()
  const out: MatchSuggestion[] = []
  for (const m of all) {
    const key = targetKey(m.target)
    if (usedTx.has(m.tx.id) || usedTarget.has(key)) continue
    usedTx.add(m.tx.id)
    usedTarget.add(key)
    out.push(m)
  }
  return out.sort((a, b) => b.tx.date.localeCompare(a.tx.date))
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

/** A recorded payment and the same money on a UPI statement are at most this many days apart. */
const SAME_PAYMENT_DAYS = 7

/**
 * UPI payments in a month that look like a bill or subscription payment already recorded by hand, so the same
 * money counts twice: once as the bill, once as UPI spending. Nothing changes until someone says they're the same.
 */
export function findDoubleCounts(data: AppData, month: string): DoubleCount[] {
  const linked = new Set(data.upiTransactions.map((t) => t.linkedPaymentId).filter(Boolean))
  const bills = new Map(data.bills.map((b) => [b.id, b]))
  const subs = new Map(data.subscriptions.map((s) => [s.id, s]))
  const payments = data.payments.filter((p) => !linked.has(p.id) && Math.abs(daysBetween(p.paidOn, `${month}-15`)) <= 31)
  const txs = data.upiTransactions.filter((t) => t.date.startsWith(month) && everydaySpending(t) && !t.matchDismissed)
  const all: (DoubleCount & { score: number; gap: number })[] = []
  for (const tx of txs) {
    for (const p of payments) {
      const gap = daysBetween(tx.date, p.paidOn)
      if (Math.abs(gap) > SAME_PAYMENT_DAYS) continue
      const bill = p.itemKind === 'bill' ? bills.get(p.itemId) : undefined
      const sub = p.itemKind === 'subscription' ? subs.get(p.itemId) : undefined
      const name = bill?.name ?? sub?.name ?? 'Deleted item'
      const r = scoreFor(tx, name, p.amount, p.paidOn, false, bill?.payeeUpiId)
      // Said of a payment date, not a due date.
      const reasons = r?.reasons.map((x) => (x === 'on the due date' ? 'same day' : x === 'near the due date' ? 'a few days apart' : x))
      if (r && reasons) all.push({ tx, payment: p, name, reasons, score: r.score, gap: Math.abs(gap) })
    }
  }
  all.sort((a, b) => b.score - a.score || a.gap - b.gap)
  const usedTx = new Set<Id>()
  const usedPayment = new Set<Id>()
  const out: DoubleCount[] = []
  for (const m of all) {
    if (usedTx.has(m.tx.id) || usedPayment.has(m.payment.id)) continue
    usedTx.add(m.tx.id)
    usedPayment.add(m.payment.id)
    out.push({ tx: m.tx, payment: m.payment, name: m.name, reasons: m.reasons })
  }
  return out.sort((a, b) => b.tx.date.localeCompare(a.tx.date))
}
