import type { AppData, UpiCategory, UpiTransaction } from '../types'
import { categoryOfSub, planCategories, planCategory, planToUpi, upiToPlan, type PlanCategory } from './plan'

/**
 * One category list for the whole app: the Monthly budget's categories, used by bills, spends and UPI payments
 * alike, plus two choices for money that isn't spending. "uncategorized" is a payment nobody has sorted yet.
 *
 * A UPI payment still stores the older UPI category (`category`) for the server and earlier versions; its
 * `subcategoryId` holds the budget category whenever the old one can't say it (Family support, Housing…).
 */
export type Choice = PlanCategory | NotSpending | 'uncategorized'
export type NotSpending = 'sip' | 'transfers'

export interface ChoiceInfo {
  value: Choice
  label: string
  emoji: string
  color: string
  /** One line on what it covers (not-spending choices only). */
  hint?: string
}

export const notSpendingChoices: ChoiceInfo[] = [
  { value: 'sip', label: 'Savings / SIP', emoji: '📈', color: 'bg-lime-600', hint: 'Money put aside or invested, not spent' },
  { value: 'transfers', label: 'Not spending', emoji: '🔁', color: 'bg-slate-400', hint: 'Transfer to your own account, card bill, refund' },
]

const unsorted: ChoiceInfo = { value: 'uncategorized', label: 'Not sorted yet', emoji: '❔', color: 'bg-slate-300' }

/** Every category someone can pick for a payment: spending first, then the not-spending ones. */
export const spendingChoices: ChoiceInfo[] = planCategories.map((c) => ({ value: c.value, label: c.label, emoji: c.emoji, color: c.color }))
export const allChoices: ChoiceInfo[] = [...spendingChoices, ...notSpendingChoices]

const byValue = new Map<Choice, ChoiceInfo>([...allChoices, unsorted].map((c) => [c.value, c]))
export const choiceInfo = (c: Choice): ChoiceInfo => byValue.get(c) ?? unsorted
export const choiceLabel = (c: Choice) => choiceInfo(c).label
export const isSpending = (c: Choice): c is PlanCategory => c in planCategory

/** The choice a stored UPI category and subcategory stand for. */
export function choiceFrom(data: Pick<AppData, 'subcategories'>, category: UpiCategory, subcategoryId?: string | null): Choice {
  if (category === 'sip' || category === 'transfers') return category
  const fromSub = categoryOfSub(data, subcategoryId ?? undefined)
  if (fromSub) return fromSub
  if (category === 'uncategorized') return 'uncategorized'
  return upiToPlan[category] ?? 'uncategorized'
}

export const choiceOf = (data: Pick<AppData, 'subcategories'>, t: Pick<UpiTransaction, 'category' | 'subcategoryId'>) => choiceFrom(data, t.category, t.subcategoryId)

/**
 * How a choice is stored on a UPI payment or merchant rule. The subcategory is set only when the older UPI
 * category can't say it on its own; null clears one left from an earlier choice.
 */
export function storeChoice(c: Choice): { category: UpiCategory; subcategoryId: string | null } {
  if (!isSpending(c)) return { category: c, subcategoryId: null }
  const category = planToUpi[c]
  return { category, subcategoryId: category !== 'uncategorized' && upiToPlan[category] === c ? null : c }
}
