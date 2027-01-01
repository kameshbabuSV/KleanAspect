import type { AppData, Id, ISODate, SavingsGoal, SavingsTransaction, UpiTransaction } from '../types'
import { diffDays } from './dates'
import { amountOn, isOpening } from './sip'
import { countsAsSpending } from './upi'

// UPI payments that went into a savings goal or SIP. A savings entry linked to a UPI payment is that payment's money,
// so it counts once: as saved. An unlinked SIP payment with the same amount as an instalment recorded within
// COVER_DAYS (an auto-debit SIP records its own) is taken to be that instalment; any other SIP payment counts as saved by itself.

/** How far apart a statement's SIP payment and a recorded instalment of the same amount may be and still be one. */
export const COVER_DAYS = 10
/** How far back and ahead the picker looks for recorded instalments to link. */
const PICK_DAYS = 31

type UpiLike = Pick<UpiTransaction, 'date' | 'amount'> & { id?: Id }

const sameAmount = (a: number, b: number) => Math.abs(a - b) < 1
const daysApart = (a: ISODate, b: ISODate) => Math.abs(diffDays(a, b))

/** Contributions that a UPI payment can be (instalments and top-ups, not a starting balance), not yet linked to another. */
const linkable = (data: Pick<AppData, 'savingsTransactions'>, txId?: Id) =>
  data.savingsTransactions.filter((s) => s.type === 'contribution' && !isOpening(s) && (!s.upiTransactionId || s.upiTransactionId === txId))

/** The savings entry a UPI payment is linked to, if any. */
export const savingsEntryOf = (data: Pick<AppData, 'savingsTransactions'>, txId: Id) => data.savingsTransactions.find((s) => s.upiTransactionId === txId)

export interface SipPayment {
  tx: UpiTransaction
  /** Counts as saved by itself: no savings entry stands for it. */
  counted: boolean
  /** The entry that stands for it: linked, or an instalment of the same amount recorded within COVER_DAYS. */
  entry?: SavingsTransaction
  linked: boolean
}

/** A month's SIP payments from UPI statements, oldest first, each counted as saved or covered by a savings entry. */
export function sipPayments(data: AppData, month: string, onlyUserId?: Id): SipPayment[] {
  const byTx = new Map(data.savingsTransactions.flatMap((s) => (s.upiTransactionId ? [[s.upiTransactionId, s] as const] : [])))
  const free = linkable(data).filter((s) => !s.upiTransactionId)
  const used = new Set<Id>()
  return data.upiTransactions
    .filter((t) => t.date.startsWith(month) && countsAsSpending(t) && !t.linkedPaymentId && t.category === 'sip' && (!onlyUserId || t.paidByUserId === onlyUserId))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((tx): SipPayment => {
      const entry = byTx.get(tx.id)
      if (entry) return { tx, counted: false, entry, linked: true }
      const cover = free
        .filter((s) => !used.has(s.id) && sameAmount(s.amount, tx.amount) && daysApart(s.date, tx.date) <= COVER_DAYS)
        .sort((a, b) => daysApart(a.date, tx.date) - daysApart(b.date, tx.date))[0]
      if (cover) used.add(cover.id)
      return { tx, counted: !cover, entry: cover, linked: false }
    })
}

export interface SavingsChoices {
  /** Contributions already recorded around the payment's date, the same amount first. */
  recorded: { entry: SavingsTransaction; goal: SavingsGoal; same: boolean }[]
  /** Goals and SIPs it can be a new instalment of: active ones, those whose instalment is this amount first. */
  goals: { goal: SavingsGoal; same: boolean }[]
}

/** What a UPI payment could have paid into: an instalment already recorded, or a new one on a goal. */
export function savingsChoicesFor(data: Pick<AppData, 'savingsGoals' | 'savingsTransactions'>, tx: UpiLike): SavingsChoices {
  const goals = new Map(data.savingsGoals.map((g) => [g.id, g]))
  const recorded = linkable(data, tx.id)
    .filter((s) => goals.has(s.goalId) && daysApart(s.date, tx.date) <= PICK_DAYS)
    .map((entry) => ({ entry, goal: goals.get(entry.goalId)!, same: sameAmount(entry.amount, tx.amount) }))
    .sort((a, b) => Number(b.same) - Number(a.same) || daysApart(a.entry.date, tx.date) - daysApart(b.entry.date, tx.date))
  const open = data.savingsGoals
    .filter((g) => g.status === 'active')
    .map((goal) => ({ goal, same: sameAmount(amountOn(goal, tx.date), tx.amount) }))
    .sort((a, b) => Number(b.same) - Number(a.same) || a.goal.name.localeCompare(b.goal.name))
  return { recorded, goals: open }
}

/** Where a statement's SIP payment goes: a recorded instalment, or a new one on a goal. */
export type SavingsLink = { entryId: Id } | { goalId: Id }

/**
 * The link to suggest for each statement row, never a guess: the one instalment of that amount recorded within
 * COVER_DAYS, else the one active goal whose instalment is that amount. Two rows never get the same instalment.
 */
export function suggestSavingsLinks(data: Pick<AppData, 'savingsGoals' | 'savingsTransactions'>, rows: (UpiLike & { key: string })[]): Map<string, SavingsLink> {
  const out = new Map<string, SavingsLink>()
  const used = new Set<Id>()
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const { recorded, goals } = savingsChoicesFor(data, r)
    const near = recorded.filter((c) => c.same && !used.has(c.entry.id) && daysApart(c.entry.date, r.date) <= COVER_DAYS)
    if (near.length) {
      // The nearest, unless two are as near: then ask.
      const d0 = daysApart(near[0].entry.date, r.date)
      if (near.length === 1 || daysApart(near[1].entry.date, r.date) > d0) {
        used.add(near[0].entry.id)
        out.set(r.key, { entryId: near[0].entry.id })
      }
      continue
    }
    const same = goals.filter((g) => g.same)
    if (same.length === 1) out.set(r.key, { goalId: same[0].goal.id })
  }
  return out
}
