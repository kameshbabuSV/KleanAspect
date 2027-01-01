import type { AppData, BillCategory, Id, ISODate, MonthPlan, SubscriptionCategory, UpiCategory, UpiTransaction } from '../types'
import { endOfMonth, formatDate, formatMonth, startOfMonth } from './dates'
import { otherIncomeIn } from './income'
import { allOccurrenceViews } from './selectors'
import { amountOn, instalmentDates, isInstalment, isOpening } from './sip'
import { everydaySpending } from './upi'
import { sipPayments } from './savingsMatch'

// The monthly plan: every rupee spent lands in one plan category (and a subcategory within it), from
// wherever it was recorded: a bill or subscription payment, fuel or servicing, an imported UPI payment
// or a spend added by hand. The month's income is every person's salary plus other income, and what's
// left at the end of the month is saved.

export type PlanCategory =
  | 'housing'
  | 'utilities'
  | 'groceries'
  | 'food'
  | 'transport'
  | 'travel'
  | 'shopping'
  | 'health'
  | 'loans'
  | 'insurance'
  | 'education'
  | 'subscriptions'
  | 'entertainment'
  | 'household'
  | 'personal'
  | 'other'

export interface PlanCategoryInfo {
  value: PlanCategory
  label: string
  /** Short name for messages: "₹1,100 saved on groceries". */
  noun: string
  emoji: string
  /** Dot / bar colour (one hue per category, used everywhere the category appears). */
  color: string
  /** Soft background and text for chips and icons. */
  soft: string
  /** Ready-made subcategories: [key, name]. Their ids are "category.key", or the key itself when it has a dot (one moved from another category). */
  subs: [string, string][]
  /** A nudge for a month over plan. */
  tip: string
}

export const planCategories: PlanCategoryInfo[] = [
  { value: 'housing', label: 'Housing', noun: 'housing', emoji: '🏠', color: 'bg-sky-600', soft: 'bg-sky-50 text-sky-700', subs: [['rent', 'Rent'], ['maintenance', 'Society maintenance'], ['tax', 'Property tax']], tip: 'Housing costs are hard to cut, so plan a little higher next month.' },
  { value: 'utilities', label: 'Bills & utilities', noun: 'bills', emoji: '💡', color: 'bg-cyan-500', soft: 'bg-cyan-50 text-cyan-700', subs: [['electricity', 'Electricity'], ['water', 'Water'], ['gas', 'Gas'], ['mobile', 'Mobile'], ['internet', 'Internet & DTH']], tip: 'Check for a plan change or an unusually high meter reading.' },
  { value: 'groceries', label: 'Groceries', noun: 'groceries', emoji: '🛒', color: 'bg-emerald-500', soft: 'bg-emerald-50 text-emerald-700', subs: [['vegetables', 'Vegetables'], ['fruits', 'Fruits'], ['dairy', 'Milk & dairy'], ['kirana', 'Kirana & staples'], ['meat', 'Meat & fish']], tip: 'A weekly list helps cut the small extra trips.' },
  { value: 'food', label: 'Food & dining', noun: 'food', emoji: '🍽️', color: 'bg-orange-500', soft: 'bg-orange-50 text-orange-700', subs: [['delivery', 'Swiggy / Zomato'], ['dining', 'Dining out'], ['snacks', 'Snacks & tea']], tip: 'Fewer delivery nights next month?' },
  // "transport" is the id the fuel category always had ("Fuel & travel" until travel got its own category).
  { value: 'transport', label: 'Fuel & vehicle', noun: 'fuel and vehicle costs', emoji: '⛽', color: 'bg-amber-500', soft: 'bg-amber-50 text-amber-800', subs: [['fuel', 'Fuel'], ['servicing', 'Servicing & repairs'], ['parking', 'Parking & tolls']], tip: 'Combining trips and car-pooling add up.' },
  // Cab and metro keep their old ids (transport.cab, transport.metro), so spends sorted before the split move here with them.
  { value: 'travel', label: 'Transport', noun: 'transport', emoji: '🚕', color: 'bg-yellow-600', soft: 'bg-yellow-50 text-yellow-800', subs: [['transport.cab', 'Cab & auto'], ['transport.metro', 'Bus, metro & train'], ['flights', 'Flights']], tip: 'A monthly pass is often cheaper than paying for each trip.' },
  { value: 'shopping', label: 'Shopping', noun: 'shopping', emoji: '🛍️', color: 'bg-violet-500', soft: 'bg-violet-50 text-violet-700', subs: [['clothes', 'Clothes & shoes'], ['online', 'Online orders'], ['electronics', 'Electronics'], ['gifts', 'Gifts']], tip: 'Try a 48-hour wait before buying anything that isn’t needed.' },
  { value: 'health', label: 'Health', noun: 'health', emoji: '💊', color: 'bg-rose-500', soft: 'bg-rose-50 text-rose-700', subs: [['medicines', 'Medicines'], ['doctor', 'Doctor visits'], ['tests', 'Tests & scans'], ['fitness', 'Gym & fitness']], tip: 'Health comes first. Plan a buffer for it next month.' },
  { value: 'loans', label: 'Loans & cards', noun: 'loans and cards', emoji: '🏦', color: 'bg-indigo-500', soft: 'bg-indigo-50 text-indigo-700', subs: [['emi', 'Loan EMIs'], ['card', 'Credit card bills']], tip: 'Check whether the card bill had spends that belong in other categories.' },
  { value: 'insurance', label: 'Insurance', noun: 'insurance', emoji: '🛡️', color: 'bg-blue-500', soft: 'bg-blue-50 text-blue-700', subs: [['health', 'Health'], ['life', 'Life'], ['vehicle', 'Vehicle']], tip: 'Yearly premiums land in one month; plan for them ahead.' },
  { value: 'education', label: 'Education', noun: 'education', emoji: '🎓', color: 'bg-teal-600', soft: 'bg-teal-50 text-teal-700', subs: [['fees', 'School & college fees'], ['tuition', 'Tuition & classes'], ['books', 'Books & supplies']], tip: 'Term fees come in bursts; spread them across months in the plan.' },
  { value: 'subscriptions', label: 'Subscriptions', noun: 'subscriptions', emoji: '📺', color: 'bg-fuchsia-500', soft: 'bg-fuchsia-50 text-fuchsia-700', subs: [], tip: 'Any subscription nobody used this month?' },
  { value: 'entertainment', label: 'Entertainment', noun: 'entertainment', emoji: '🎬', color: 'bg-pink-500', soft: 'bg-pink-50 text-pink-700', subs: [['movies', 'Movies & events'], ['outings', 'Outings & trips'], ['hobbies', 'Hobbies']], tip: 'Pick one big outing a month and enjoy it guilt-free.' },
  { value: 'household', label: 'Household', noun: 'household', emoji: '🧹', color: 'bg-lime-600', soft: 'bg-lime-50 text-lime-800', subs: [['help', 'Domestic help'], ['repairs', 'Repairs'], ['furniture', 'Furniture & appliances'], ['cleaning', 'Cleaning supplies']], tip: 'One-off repairs happen. Keep a small buffer for them.' },
  { value: 'personal', label: 'Personal care', noun: 'personal care', emoji: '💇', color: 'bg-purple-500', soft: 'bg-purple-50 text-purple-700', subs: [['salon', 'Salon & grooming'], ['pocket', 'Pocket money'], ['donations', 'Donations']], tip: 'Small personal spends add up; give them a fixed amount.' },
  { value: 'other', label: 'Other', noun: 'other things', emoji: '📦', color: 'bg-slate-400', soft: 'bg-slate-100 text-slate-700', subs: [['misc', 'Miscellaneous']], tip: 'Sorting these into categories shows where the money really went.' },
]

export const planCategory = Object.fromEntries(planCategories.map((c) => [c.value, c])) as Record<PlanCategory, PlanCategoryInfo>

/** Where each UPI category's spending goes in the plan (SIPs are saved, transfers aren't spending). */
export const upiToPlan: Record<UpiCategory, PlanCategory | null> = {
  food: 'food',
  groceries: 'groceries',
  pharmacy: 'health',
  fuel: 'transport',
  transport: 'travel',
  shopping: 'shopping',
  bills: 'utilities',
  healthcare: 'health',
  entertainment: 'entertainment',
  household: 'household',
  personal: 'personal',
  sip: null,
  transfers: null,
  uncategorized: 'other',
}

/** The UPI category a spend added by hand is stored with (so the UPI page and budgets keep working). */
export const planToUpi: Record<PlanCategory, UpiCategory> = {
  housing: 'bills',
  utilities: 'bills',
  groceries: 'groceries',
  food: 'food',
  transport: 'fuel',
  travel: 'transport',
  shopping: 'shopping',
  health: 'healthcare',
  loans: 'bills',
  insurance: 'bills',
  education: 'personal',
  subscriptions: 'entertainment',
  entertainment: 'entertainment',
  household: 'household',
  personal: 'personal',
  other: 'uncategorized',
}

const billToPlan: Record<BillCategory, [PlanCategory, string?]> = {
  housing: ['housing', 'housing.rent'],
  utilities: ['utilities'],
  mobile: ['utilities', 'utilities.mobile'],
  internet: ['utilities', 'utilities.internet'],
  loan: ['loans', 'loans.emi'],
  'credit-card': ['loans', 'loans.card'],
  insurance: ['insurance'],
  education: ['education', 'education.fees'],
  other: ['other'],
}

const subscriptionLabel: Record<SubscriptionCategory, string> = {
  entertainment: 'Video & streaming',
  music: 'Music',
  shopping: 'Shopping memberships',
  cloud: 'Cloud storage',
  software: 'Apps & software',
  fitness: 'Fitness',
  news: 'News & reading',
  other: 'Other',
}

// ---------------------------------------------------------------- Subcategories

/** Money out that isn't spending can be sorted too ("Mutual fund", "To my own account"); it still never counts against the plan. */
export const notSpendingGroups = {
  sip: { label: 'SIP / Investments', noun: 'investment', emoji: '📈', subs: [['mutual-fund', 'Mutual fund'], ['stocks', 'Stocks'], ['gold', 'Gold'], ['retirement', 'PPF / NPS'], ['deposit', 'FD / RD']] as [string, string][] },
  transfers: { label: 'Transfers', noun: 'transfer', emoji: '🔁', subs: [['own', 'To my own account'], ['family', 'To family'], ['cash', 'Cash withdrawal']] as [string, string][] },
}

/** What a subcategory sits under: a plan category, or a kind of money out that isn't spending. */
export type SubGroup = PlanCategory | keyof typeof notSpendingGroups

export const isSubGroup = (c: string): c is SubGroup => c in planCategory || c in notSpendingGroups

/** Label, noun, emoji and ready-made subcategories of a group. */
export const subGroupInfo = (g: SubGroup): { label: string; noun: string; emoji: string; subs: [string, string][] } =>
  g in notSpendingGroups ? notSpendingGroups[g as keyof typeof notSpendingGroups] : planCategory[g as PlanCategory]

/** The subcategory list a UPI category picks from (null: money in, or nothing to sort by). */
export const subGroupOfUpi = (c: UpiCategory): SubGroup | null => upiToPlan[c] ?? (c in notSpendingGroups ? (c as SubGroup) : null)

export interface SubcategoryView {
  id: string
  category: SubGroup
  name: string
  builtIn: boolean
  hidden: boolean
}

/** Built-in subcategories, with the household's renames and hides applied, then the ones it added. */
export function subcategoriesOf(data: Pick<AppData, 'subcategories'>, category: SubGroup, includeHidden = false): SubcategoryView[] {
  const saved = new Map(data.subcategories.map((s) => [s.id, s]))
  const builtIn = (category === 'subscriptions'
    ? (Object.entries(subscriptionLabel) as [string, string][])
    : subGroupInfo(category).subs
  ).map(([key, name]): SubcategoryView => {
    const id = key.includes('.') ? key : `${category}.${key}`
    const s = saved.get(id)
    return { id, category, name: s?.name || name, builtIn: true, hidden: !!s?.hidden }
  })
  const added = data.subcategories
    .filter((s) => s.category === category && !s.id.startsWith(`${category}.`))
    .map((s): SubcategoryView => ({ id: s.id, category, name: s.name, builtIn: false, hidden: s.hidden }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return [...builtIn, ...added].filter((s) => includeHidden || !s.hidden)
}

/** A subcategory's name, hidden or not ("" when it no longer exists). */
export function subcategoryName(data: Pick<AppData, 'subcategories'>, id: string | undefined): string {
  const group = groupOfSub(data, id)
  return group ? (subcategoriesOf(data, group, true).find((s) => s.id === id)?.name ?? '') : ''
}

/** Ready-made subcategories listed under another category than their id says (see "travel"). */
const movedSubs = new Map<string, PlanCategory>(planCategories.flatMap((c) => c.subs.filter(([key]) => key.includes('.')).map(([key]): [string, PlanCategory] => [key, c.value])))

/** The plan category of a subcategory id, if it's known. A SIP or transfer subcategory has none: it isn't spending. */
export function categoryOfSub(data: Pick<AppData, 'subcategories'>, id: string | undefined): PlanCategory | undefined {
  if (!id) return undefined
  // A spend added by hand without a subcategory carries just its category.
  if (id in planCategory) return id as PlanCategory
  const g = groupOfSub(data, id)
  return g && g in planCategory ? (g as PlanCategory) : undefined
}

/** The group a subcategory id belongs to: a plan category, SIP / investment or transfers. */
export function groupOfSub(data: Pick<AppData, 'subcategories'>, id: string | undefined): SubGroup | undefined {
  if (!id || isSubGroup(id)) return undefined
  const c = movedSubs.get(id) ?? (id.includes('.') ? id.split('.')[0] : data.subcategories.find((s) => s.id === id)?.category)
  return c && isSubGroup(c) ? c : undefined
}

// ---------------------------------------------------------------- Spends

export type SpendSource = 'bill' | 'subscription' | 'fuel' | 'service' | 'upi' | 'manual'

/** One rupee amount that went out, wherever it was recorded. */
export interface Spend {
  key: string
  date: ISODate
  amount: number
  category: PlanCategory
  /** A subcategory id, or a label of its own (a bill's name) when it has no id. */
  subId?: string
  subLabel: string
  userId: Id
  title: string
  source: SpendSource
  /** A bill payment: the due date of the period it paid. The spend counts in that month, whenever it was paid. */
  dueDate?: ISODate
}

/** Where a UPI payment (imported or added by hand) lands in the plan. Null: not spending (SIP, transfer). */
export function planCategoryOfUpi(data: Pick<AppData, 'subcategories'>, t: UpiTransaction): PlanCategory | null {
  return categoryOfSub(data, t.subcategoryId) ?? upiToPlan[t.category]
}

/** Every spend in a month ("2026-12"). */
export function spendsIn(data: AppData, month: string): Spend[] {
  const out: Spend[] = []
  const inMonth = (d: ISODate) => d.startsWith(month)
  const bills = new Map(data.bills.map((b) => [b.id, b]))
  const subs = new Map(data.subscriptions.map((s) => [s.id, s]))
  const dueOf = new Map(data.occurrences.map((o) => [o.id, o.dueDate]))
  for (const p of data.payments) {
    // A bill counts in the month it was due: November's rent paid on 1 December is November's, and
    // December's paid early on 30 November is December's. A subscription counts when it was paid.
    const due = p.itemKind === 'bill' && p.occurrenceId ? dueOf.get(p.occurrenceId) : undefined
    if (!inMonth(due ?? p.paidOn)) continue
    if (p.itemKind === 'bill') {
      const b = bills.get(p.itemId)
      const [category, subId] = b ? billToPlan[b.category] : (['other'] as [PlanCategory])
      out.push({ key: `p:${p.id}`, date: p.paidOn, amount: p.amount, category, subId, subLabel: subId ? subcategoryName(data, subId) : (b?.name ?? 'Bill'), userId: p.paidByUserId, title: b?.name ?? 'Bill', source: 'bill', dueDate: due })
    } else {
      const s = subs.get(p.itemId)
      const subId = s ? `subscriptions.${s.category}` : undefined
      out.push({ key: `p:${p.id}`, date: p.paidOn, amount: p.amount, category: 'subscriptions', subId, subLabel: subId ? subcategoryName(data, subId) : 'Subscription', userId: p.paidByUserId, title: s?.name ?? 'Subscription', source: 'subscription' })
    }
  }
  const vehicles = new Map(data.vehicles.map((v) => [v.id, v]))
  const fuel = data.fuelLogs.filter((f) => inMonth(f.date))
  for (const f of fuel) {
    const v = vehicles.get(f.vehicleId)
    out.push({ key: `f:${f.id}`, date: f.date, amount: f.totalCost, category: 'transport', subId: 'transport.fuel', subLabel: subcategoryName(data, 'transport.fuel'), userId: f.paidByUserId ?? v?.responsibleUserId ?? '', title: `Fuel · ${v?.name ?? 'vehicle'}`, source: 'fuel' })
  }
  for (const m of data.maintenance.filter((x) => inMonth(x.date))) {
    const v = vehicles.get(m.vehicleId)
    out.push({ key: `m:${m.id}`, date: m.date, amount: m.cost, category: 'transport', subId: 'transport.servicing', subLabel: subcategoryName(data, 'transport.servicing'), userId: m.paidByUserId ?? v?.responsibleUserId ?? '', title: `${m.title} · ${v?.name ?? 'vehicle'}`, source: 'service' })
  }
  for (const t of data.upiTransactions) {
    if (!inMonth(t.date) || !everydaySpending(t)) continue
    // Fuel fills logged on the Vehicles page already count: UPI fuel payments would count them twice.
    if (fuel.length && t.category === 'fuel' && !t.subcategoryId) continue
    const category = planCategoryOfUpi(data, t)
    if (!category) continue
    const name = subcategoryName(data, t.subcategoryId)
    out.push({ key: `u:${t.id}`, date: t.date, amount: t.amount, category, subId: name ? t.subcategoryId : undefined, subLabel: name || 'Not sorted', userId: t.paidByUserId, title: t.merchantNormalised || t.merchantRaw, source: t.sourceType === 'manual' ? 'manual' : 'upi' })
  }
  return out
}

/** Money put into savings goals and SIPs in a month, less what was taken out. */
export function savedInto(data: AppData, month: string, onlyUserId?: Id): number {
  // A goal's starting balance was saved before it was added: it is no month's saving.
  const tx = data.savingsTransactions.filter((t) => t.date.startsWith(month) && !isOpening(t) && (!onlyUserId || t.byUserId === onlyUserId))
  const goals = tx.reduce((s, t) => s + (t.type === 'contribution' ? t.amount : -t.amount), 0)
  // SIP payments on a UPI statement count unless a savings entry stands for them (linked, or the same instalment).
  return goals + sipPayments(data, month, onlyUserId).reduce((s, p) => s + (p.counted ? p.tx.amount : 0), 0)
}

// ---------------------------------------------------------------- Month plans

export const monthOf = (d: ISODate) => d.slice(0, 7)

/** "2026-12" plus or minus months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const t = y * 12 + (m - 1) + n
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

/**
 * The household's first month: when the account was set up, or earlier if records go back further
 * (a bank statement or payments entered from before). Months before it have no income or savings.
 */
export function firstMonth(data: AppData, today: ISODate): string {
  const dates = [
    data.account.configuredOn,
    ...data.payments.map((p) => p.paidOn),
    ...data.upiTransactions.map((t) => t.date),
    ...data.fuelLogs.map((f) => f.date),
    ...data.maintenance.map((m) => m.date),
    ...data.incomes.map((i) => i.receivedOn),
    ...data.savingsTransactions.map((t) => t.date),
    ...data.monthPlans.map((p) => `${p.id}-01`),
  ].filter((d): d is string => !!d)
  return monthOf(dates.reduce((m, d) => (d < m ? d : m), today))
}

/**
 * The plan in force in a month: its own, or the latest one before it. A month from before the first plan
 * (a statement imported for earlier months) is measured against the first plan.
 */
export function planFor(data: Pick<AppData, 'monthPlans'>, month: string): MonthPlan | undefined {
  const plans = [...data.monthPlans].sort((a, b) => b.id.localeCompare(a.id))
  return plans.find((p) => p.id <= month) ?? plans.at(-1)
}

export interface PlanLine {
  /** As typed: what goes out each time (a month's amount for a monthly line, ₹2,000 for a bill every 2 months). */
  amount: number
  /** How many months the amount covers: 1 a month, 2 every 2 months, 12 a year, 24 every 2 years. */
  every: number
}

/** The longest gap a plan line can have: every 4 years. */
export const MAX_EVERY = 48
/** The choices offered for how often (in months). */
export const everyChoices = [1, 2, 3, 4, 5, 6, 12, 24, 36, 48]

/** How many months a stored plan amount covers (older plans saved a year as period "year"). */
export const everyOf = (a: { period?: 'year'; every?: number }) =>
  Math.min(MAX_EVERY, Math.max(1, Math.round(a.every ?? (a.period === 'year' ? 12 : 1)) || 1))

/** "a month", "every 2 months", "a year", "every 2 years", "every 18 months". */
export function everyLabel(n: number) {
  if (n <= 1) return 'a month'
  if (n === 12) return 'a year'
  if (n % 12 === 0) return `every ${n / 12} years`
  return `every ${n} months`
}

/** "2 months", "12 months", "2 years": the stretch a line is judged over. */
export const spanLabel = (n: number) => (n > 12 && n % 12 === 0 ? `${n / 12} years` : `${n} month${n === 1 ? '' : 's'}`)

/** The plan for each category in a month (missing: no plan for it). */
export function planLines(data: Pick<AppData, 'monthPlans'>, month: string): Partial<Record<PlanCategory, PlanLine>> {
  const plan = planFor(data, month)
  return Object.fromEntries(
    (plan?.amounts ?? []).filter((a) => a.category in planCategory && a.amount > 0).map((a) => [a.category, { amount: a.amount, every: everyOf(a) }]),
  )
}

/** A plan line as a monthly amount (₹2,000 every 2 months is ₹1,000 a month). */
export const monthlyShare = (line: PlanLine) => line.amount / line.every

/**
 * What a category typically costs for one of its periods, from what was actually spent: the average over the last
 * year (whole periods of it), or over one period for lines longer than a year. Null when nothing was spent.
 */
export function typicalPeriodSpend(data: AppData, category: PlanCategory, every: number, today: ISODate): number | null {
  const month = monthOf(today)
  const since = monthsBetween(firstMonth(data, today), month) + 1
  const months = every >= 12 ? every : Math.max(every, Math.floor(Math.min(12, since) / every) * every)
  let total = 0
  for (let i = 0; i < months; i++) total += spendsOf(data, addMonths(month, -i)).filter((s) => s.category === category).reduce((t, s) => t + s.amount, 0)
  return total > 0 ? (total / months) * every : null
}

/** Months from `a` to `b` ("2026-01" to "2026-03" is 2). */
function monthsBetween(a: string, b: string) {
  const [ay, am] = a.split('-').map(Number)
  const [by, bm] = b.split('-').map(Number)
  return (by - ay) * 12 + (bm - am)
}

// spendsIn for a month, worked out once per version of the data: a line paid every few years looks back that far.
const spendCache = new WeakMap<AppData, Map<string, Spend[]>>()
function spendsOf(data: AppData, month: string): Spend[] {
  let byMonth = spendCache.get(data)
  if (!byMonth) spendCache.set(data, (byMonth = new Map()))
  let list = byMonth.get(month)
  if (!list) byMonth.set(month, (list = spendsIn(data, month)))
  return list
}

/**
 * Each person's salary in a month. The running month uses everyone's salary as it is now; a past month
 * uses what its plan remembered (the app writes it down as the month goes), else today's salaries.
 */
export function salariesIn(data: AppData, month: string, current: boolean): { userId: Id; amount: number | undefined }[] {
  if (!current) {
    const remembered = data.monthPlans.find((p) => p.id === month) ?? planFor(data, month)
    if (remembered?.salaries.length) return remembered.salaries.map((s) => ({ userId: s.userId, amount: s.amount }))
  }
  const active = data.household?.members.filter((m) => m.status === 'active').map((m) => m.userId)
  return data.users.filter((u) => !active || active.includes(u.id)).map((u) => ({ userId: u.id, amount: u.salary }))
}

// ---------------------------------------------------------------- The month's report

export interface CategoryResult {
  category: PlanCategory
  spent: number
  /** The month's share of the plan (₹2,000 every 2 months: ₹1,000). */
  planned?: number
  /**
   * A line that covers more than a month (a bill every 2 months, fees every 6, insurance every year or two):
   * the amount for one period and what went on it in the last `every` months, up to and including this one.
   * `year`: for lines between 2 and 11 months, the last 12 months against 12 months of plan.
   */
  period?: { every: number; plan: number; spent: number; lastPaid?: ISODate; year?: { plan: number; spent: number } }
  /** planned − spent (only with a plan): positive is saved, negative is over. For a period line: its plan − the period's spend. */
  diff?: number
  /** The same person's (or household's) spend on it the month before. */
  lastMonth: number
  subs: { id: string; label: string; spent: number }[]
  spends: Spend[]
}

export interface MonthReport {
  month: string
  scope: 'household' | Id
  salaries: number
  otherIncome: number
  income: number
  /** People counted in the income (no salary set: undefined; no income: 0). */
  earners: { userId: Id; amount: number | undefined }[]
  spent: number
  /** Into savings goals and SIPs (part of what's saved). */
  putAside: number
  /** income − spent − unpaid. */
  saved: number
  /** A past month: its bills still not paid (they belong to it, not to the month they're paid in). */
  unpaid: number
  /** The running month: bills due in earlier months and still unpaid, counted in their own month. */
  overdueEarlier: { total: number; count: number }
  planned: number
  categories: CategoryResult[]
  /** This month is still running. */
  current: boolean
  /** How far into the month it is (1 for a past month). */
  progress: number
  /** The running month only: bills, renewals and savings instalments still to pay by the month's end. */
  due: number
  /**
   * The running month only: income − spent − put into savings − still due, what can still be spent.
   * The dashboard's "Left this month" is this same number.
   */
  left: number
}

export function monthReport(data: AppData, month: string, today: ISODate, userId?: Id): MonthReport {
  const current = month === monthOf(today)
  const mine = (s: Spend) => !userId || s.userId === userId
  const spends = spendsOf(data, month).filter(mine)
  const previous = spendsOf(data, addMonths(month, -1)).filter(mine)
  const plans: Partial<Record<PlanCategory, PlanLine>> = userId ? {} : planLines(data, month)
  // A line that covers several months is judged on that many months up to this one.
  const back = Object.values(plans).reduce((m, l) => Math.max(m, !l || l.every === 1 ? 0 : l.every < 12 ? 12 : l.every), 0)
  const earlier = Array.from({ length: Math.max(0, back - 1) }, (_, i) => spendsOf(data, addMonths(month, -(i + 1))).filter(mine))
  /** What went on a category in the last `n` months, this one included, and the latest date. */
  const lastMonths = (category: PlanCategory, n: number) => {
    const list = [spends, ...earlier.slice(0, n - 1)].flat().filter((s) => s.category === category)
    return { spent: list.reduce((t, x) => t + x.amount, 0), lastPaid: list.reduce<ISODate | undefined>((d, x) => (!d || x.date > d ? x.date : d), undefined) }
  }

  // Before the household started there's no salary to count, or every earlier month looks fully saved.
  const started = month >= firstMonth(data, today)
  const earners = salariesIn(data, month, current)
    .filter((s) => !userId || s.userId === userId)
    .map((s) => (started ? s : { ...s, amount: undefined }))
  const salaries = earners.reduce((s, e) => s + (e.amount ?? 0), 0)
  const day = current ? today : `${month}-15`
  const otherIncome = userId ? otherIncomeIn(data, day, userId) : earners.reduce((s, e) => s + otherIncomeIn(data, day, e.userId), 0)

  const categories = planCategories
    .map(({ value }): CategoryResult => {
      const list = spends.filter((s) => s.category === value).sort((a, b) => b.date.localeCompare(a.date))
      const spent = list.reduce((s, x) => s + x.amount, 0)
      const line = plans[value]
      const planned = line ? monthlyShare(line) : undefined
      const period =
        line && line.every > 1
          ? {
              every: line.every,
              plan: line.amount,
              ...lastMonths(value, line.every),
              year: line.every < 12 ? { plan: monthlyShare(line) * 12, spent: lastMonths(value, 12).spent } : undefined,
            }
          : undefined
      const bySub = new Map<string, { id: string; label: string; spent: number }>()
      for (const s of list) {
        const k = s.subId ?? `label:${s.subLabel}`
        const row = bySub.get(k) ?? { id: k, label: s.subLabel, spent: 0 }
        row.spent += s.amount
        bySub.set(k, row)
      }
      return {
        category: value,
        spent,
        planned,
        period,
        diff: period ? period.plan - period.spent : planned !== undefined ? planned - spent : undefined,
        lastMonth: previous.filter((s) => s.category === value).reduce((t, x) => t + x.amount, 0),
        subs: [...bySub.values()].sort((a, b) => b.spent - a.spent),
        spends: list,
      }
    })
    .filter((c) => c.spent > 0 || c.planned !== undefined)

  const spent = spends.reduce((s, x) => s + x.amount, 0)
  const income = salaries + otherIncome
  const putAside = savedInto(data, month, userId)
  const owing = current ? stillDue(data, today, userId) : undefined
  const due = owing?.total ?? 0
  const unpaid = current ? 0 : unpaidIn(data, month, today, userId)
  const [y, m] = month.split('-').map(Number)
  const days = new Date(y, m, 0).getDate()
  return {
    month,
    scope: userId ?? 'household',
    salaries,
    otherIncome,
    income,
    earners,
    spent,
    putAside,
    saved: income - spent - unpaid,
    unpaid,
    overdueEarlier: owing?.earlier ?? { total: 0, count: 0 },
    planned: Object.values(plans).reduce((s, l) => s + (l ? monthlyShare(l) : 0), 0),
    categories,
    current,
    progress: current ? Number(today.slice(8, 10)) / days : 1,
    due,
    left: current ? income - spent - putAside - due : income - spent - putAside - unpaid,
  }
}

/** A past month's bills still unpaid: what is left of each one due that month (a bill belongs to its due month). */
export function unpaidIn(data: AppData, month: string, today: ISODate, userId?: Id): number {
  return allOccurrenceViews(data, today)
    .filter((v) => v.bill.status === 'active' && v.remaining > 0 && v.occurrence.dueDate.startsWith(month) && v.occurrence.dueDate < today && (!userId || v.bill.responsibleUserId === userId))
    .reduce((s, v) => s + v.remaining, 0)
}

/**
 * What still has to go out by the end of the month of `today`: this month's unpaid bills, renewals and
 * savings instalments. A yearly bill due this month counts in full; one due next month doesn't count at all.
 * With `userId`: what that person is responsible for.
 */
export function stillDue(data: AppData, today: ISODate, userId?: Id) {
  const month = monthOf(today)
  const monthStart = startOfMonth(today)
  const monthEnd = endOfMonth(today)
  const by = (id: Id | undefined) => !userId || id === userId
  const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0)
  const open = allOccurrenceViews(data, today).filter((v) => v.bill.status === 'active' && v.remaining > 0 && by(v.bill.responsibleUserId))
  // This month's bills only: one due in an earlier month belongs to that month, and is listed apart.
  const bills = sum(open.filter((v) => v.occurrence.dueDate >= monthStart && v.occurrence.dueDate <= monthEnd), (v) => v.remaining)
  const late = open.filter((v) => v.occurrence.dueDate < monthStart)
  const earlier = { total: sum(late, (v) => v.remaining), count: late.length }
  const renewals = sum(data.subscriptions.filter((x) => x.status === 'active' && x.nextRenewalDate <= monthEnd && by(x.responsibleUserId)), (x) => x.price)
  const instalments = sum(
    data.savingsGoals.filter((g) => g.status === 'active' && by(g.responsibleUserId)),
    (g) => {
      const planned = sum(instalmentDates(g, monthStart, monthEnd), (d) => amountOn(g, d))
      const done = sum(data.savingsTransactions.filter((t) => isInstalment(t, g) && t.date.startsWith(month)), (t) => t.amount)
      return Math.max(0, planned - done)
    },
  )
  return { bills, renewals, instalments, total: bills + renewals + instalments, monthEnd, earlier }
}

/** Saved (income − spent) for the months up to and including `month`, oldest first. */
export function savedTrend(data: AppData, month: string, today: ISODate, count: number, userId?: Id) {
  const start = firstMonth(data, today)
  return Array.from({ length: count }, (_, i) => addMonths(month, i - count + 1)).map((m) => {
    const r = monthReport(data, m, today, userId)
    return { month: m, income: r.income, spent: r.spent, saved: r.saved, hasData: r.spent > 0 || r.income > 0, started: m >= start }
  })
}

/** The % of a plan at which a category counts as close to it (and devices get a morning alert). 0: alerts off. */
export const alertPercent = (s: Pick<AppData['settings'], 'budgetAlertPercent'>) => s.budgetAlertPercent ?? 80

/** How full a category is: this month against its plan, or for a line every few months, its last period against one period's plan. */
export const planRatio = (c: CategoryResult) => (c.period ? c.period.spent / c.period.plan : c.planned ? c.spent / c.planned : 0)

// ---------------------------------------------------------------- Messages

export type Tone = 'saved' | 'over' | 'even' | 'on-track' | 'warn' | 'less' | 'more'

/** Picks the same line for the same month and category, so messages don't jump on every render. */
function pick(lines: string[], seed: string) {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0
  return lines[Math.abs(h) % lines.length]
}

export interface CategoryMessage {
  tone: Tone
  text: string
}

/**
 * A short, friendly line for one category. With a plan: saved or over (or, mid-month, on track or
 * running ahead). Without one (a person's own view, or an unplanned category): against last month.
 */
export function categoryMessage(r: CategoryResult, month: string, progress: number, fmt: (n: number) => string): CategoryMessage | null {
  const info = planCategory[r.category]
  const seed = `${month}:${r.category}`
  if (r.period) {
    const p = r.period
    const plan = `${fmt(p.plan)} ${everyLabel(p.every)}`
    const span = spanLabel(p.every)
    const left = p.plan - p.spent
    const year = p.year ? ` Last 12 months: ${fmt(p.year.spent)} against ${fmt(p.year.plan)} planned.` : ''
    if (left < 0) return { tone: 'over', text: `${fmt(-left)} over the ${info.noun} plan of ${plan} (last ${span}). ${info.tip}${year}` }
    if (!p.spent) return { tone: 'on-track', text: `Nothing on ${info.noun} in the last ${span}. ${plan} planned.` }
    if (!r.spent) {
      const next = p.lastPaid ? ` Next one around ${formatMonth(`${addMonths(p.lastPaid.slice(0, 7), p.every)}-01`)}.` : ''
      return { tone: 'on-track', text: `${fmt(p.spent)} paid${p.lastPaid ? ` on ${formatDate(p.lastPaid)}` : ''}, within the ${plan} plan.${next}${year}` }
    }
    if (left === 0) return { tone: 'even', text: `🎯 Spot on the ${info.noun} plan of ${plan}.${year}` }
    return { tone: progress < 1 ? 'on-track' : 'saved', text: `${fmt(left)} under the ${info.noun} plan: ${fmt(p.spent)} of ${plan} (last ${span}).${year}` }
  }
  if (r.planned !== undefined && r.diff !== undefined) {
    if (progress < 1) {
      if (r.diff < 0) return { tone: 'over', text: `${fmt(-r.diff)} over the ${info.noun} plan already. ${info.tip}` }
      const pace = r.spent / r.planned
      if (pace > progress + 0.15 && pace >= 0.6) return { tone: 'warn', text: `${Math.round(pace * 100)}% of the ${info.noun} plan used, ${Math.round(progress * 100)}% of the month gone. Go easy for a bit.` }
      return { tone: 'on-track', text: pick([`On track: ${fmt(r.diff)} left for ${info.noun}.`, `Nice pace on ${info.noun}: ${fmt(r.diff)} still to go.`, `${fmt(r.diff)} left for ${info.noun}. Keep it up!`], seed) }
    }
    if (r.diff > 0)
      return { tone: 'saved', text: pick([`🎉 Yay! ${fmt(r.diff)} saved on ${info.noun}.`, `🎉 ${fmt(r.diff)} under plan on ${info.noun}. Well done!`, `🙌 You kept ${fmt(r.diff)} of the ${info.noun} money. Nice!`], seed) }
    if (r.diff < 0)
      return { tone: 'over', text: pick([`😬 ${fmt(-r.diff)} over on ${info.noun}. ${info.tip}`, `${fmt(-r.diff)} more than planned on ${info.noun}. ${info.tip}`], seed) }
    return { tone: 'even', text: `🎯 Spot on: exactly the ${info.noun} plan.` }
  }
  if (!r.lastMonth || !r.spent) return null
  const change = r.spent - r.lastMonth
  if (Math.abs(change) < Math.max(100, r.lastMonth * 0.05)) return { tone: 'even', text: `About the same on ${info.noun} as last month.` }
  if (progress < 1) return change > 0 ? { tone: 'more', text: `Already ${fmt(change)} more on ${info.noun} than all of last month.` } : null
  return change < 0
    ? { tone: 'less', text: pick([`🎉 ${fmt(-change)} less on ${info.noun} than last month.`, `👍 Down ${fmt(-change)} on ${info.noun} from last month.`], seed) }
    : { tone: 'more', text: `${fmt(change)} more on ${info.noun} than last month.` }
}

/** One line for the top of the report. */
export function headline(r: MonthReport, fmt: (n: number) => string, hasIncome: boolean): CategoryMessage {
  const seed = `${r.month}:${r.scope}`
  if (!hasIncome) {
    if (!r.spent) return { tone: 'even', text: 'Nothing spent yet this month.' }
    return { tone: 'even', text: `${fmt(r.spent)} spent ${r.current ? 'so far this month' : 'this month'}.` }
  }
  if (r.current) {
    if (r.saved < 0) return { tone: 'over', text: `Spending is ${fmt(-r.saved)} past this month’s income. Time to slow down.` }
    if (r.left < 0) return { tone: 'warn', text: `With ${fmt(r.due)} still due, this month is ${fmt(-r.left)} short. Hold back where you can.` }
    const after = r.due > 0 ? ' after the bills still due' : ''
    return { tone: 'on-track', text: pick([`${fmt(r.left)} left to spend this month${after}. Keep going!`, `So far so good: ${fmt(r.left)} left this month${after}.`], seed) }
  }
  if (r.saved > 0) {
    const pct = r.income ? Math.round((r.saved / r.income) * 100) : 0
    return { tone: 'saved', text: pick([`🎉 Yay! You saved ${fmt(r.saved)} this month (${pct}% of income).`, `🎉 ${fmt(r.saved)} saved this month, ${pct}% of what came in. Brilliant!`], seed) }
  }
  if (r.saved < 0) return { tone: 'over', text: `😬 ${fmt(-r.saved)} more went out than came in this month.` }
  return { tone: 'even', text: 'Every rupee was spent this month: nothing saved, nothing short.' }
}

const planNoteExamples: Partial<Record<PlanCategory, string>> = {
  groceries: 'milk, vegetables',
  health: 'fever medicine, ear check-up',
  food: 'lunch with the team',
  transport: 'petrol, puncture',
  travel: 'auto to the station',
  shopping: 'school shoes',
  education: 'term fees, notebooks',
  entertainment: 'movie tickets',
  household: 'plumber',
  personal: 'haircut',
  utilities: 'electricity',
  housing: 'society maintenance',
}

/** An example note for a spend in a budget category ("e.g. milk, vegetables"), or "" when there's none. */
export const planNoteExample = (c: PlanCategory | '' | undefined) => (c && planNoteExamples[c] ? `e.g. ${planNoteExamples[c]}` : '')
