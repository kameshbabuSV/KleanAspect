import type { AppData, Id } from '../types'

/** What's in the joint account: money put in, less money taken out and payments made from it. */
export function potBalance(data: Pick<AppData, 'potEntries' | 'payments'>): number {
  const entries = data.potEntries.reduce((s, e) => s + (e.kind === 'deposit' ? e.amount : -e.amount), 0)
  const paid = data.payments.filter((p) => p.fromPot).reduce((s, p) => s + p.amount, 0)
  return entries - paid
}

/** One person's money into the joint account in a month ("2026-12"), less what they took out. */
export function putIntoPot(data: Pick<AppData, 'potEntries'>, userId: Id, month: string): number {
  return data.potEntries
    .filter((e) => e.userId === userId && e.date.startsWith(month))
    .reduce((s, e) => s + (e.kind === 'deposit' ? e.amount : -e.amount), 0)
}

/** Paid from the joint account in a month. */
export function paidFromPot(data: Pick<AppData, 'payments'>, month: string): number {
  return data.payments.filter((p) => p.fromPot && p.paidOn.startsWith(month)).reduce((s, p) => s + p.amount, 0)
}
