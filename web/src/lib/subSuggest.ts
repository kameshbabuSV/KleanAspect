import type { AppData, BillingCycle, Id, ISODate, SubscriptionCategory, UpiTransaction } from '../types'
import { addDays, addMonths, diffDays } from './dates'

// Subscriptions hiding in UPI history: a well-known service paid by UPI, or the same small amount to the same
// merchant every month (or quarter, or year). Suggested on the Subscriptions page; nothing is added until someone
// says so, and "Not a subscription" is remembered on the device.

export interface SubSuggestion {
  /** Stable per merchant, for "Not a subscription". */
  key: string
  name: string
  category: SubscriptionCategory
  price: number
  cycle: BillingCycle
  /** The last payment, and when the next one is likely. */
  last: ISODate
  next: ISODate
  count: number
  txIds: Id[]
}

/** Well-known services: [pattern in the narration, name, category]. */
const KNOWN: [RegExp, string, SubscriptionCategory][] = [
  [/NETFLIX/, 'Netflix', 'entertainment'],
  [/JIO ?HOTSTAR|HOTSTAR/, 'JioHotstar', 'entertainment'],
  [/PRIME ?VIDEO|AMAZON ?PRIME/, 'Amazon Prime', 'shopping'],
  [/YOUTUBE|YT ?PREMIUM/, 'YouTube Premium', 'entertainment'],
  [/SPOTIFY/, 'Spotify', 'music'],
  [/JIO ?SAAVN|SAAVN/, 'JioSaavn', 'music'],
  [/GAANA/, 'Gaana', 'music'],
  [/ZEE5/, 'ZEE5', 'entertainment'],
  [/SONY ?LIV/, 'SonyLIV', 'entertainment'],
  [/ICLOUD/, 'iCloud+', 'cloud'],
  [/GOOGLE ?ONE|GOOGLE ?STORAGE/, 'Google One', 'cloud'],
  [/APPLE ?(MEDIA|SERVICES|COM)|ITUNES/, 'Apple services', 'software'],
  [/MICROSOFT|OFFICE ?365|MS ?365/, 'Microsoft 365', 'software'],
  [/ADOBE/, 'Adobe', 'software'],
  [/CHATGPT|OPENAI/, 'ChatGPT', 'software'],
  [/LINKEDIN/, 'LinkedIn Premium', 'software'],
  [/AUDIBLE/, 'Audible', 'news'],
  [/KINDLE/, 'Kindle Unlimited', 'news'],
  [/TIMES ?PRIME/, 'Times Prime', 'news'],
  [/CULT ?FIT|CULTFIT|CURE ?FIT/, 'cult.fit', 'fitness'],
  [/SWIGGY ?ONE/, 'Swiggy One', 'shopping'],
  [/ZOMATO ?GOLD/, 'Zomato Gold', 'shopping'],
]

const CYCLES: { cycle: BillingCycle; days: [number, number]; months: number }[] = [
  { cycle: 'monthly', days: [25, 35], months: 1 },
  { cycle: 'quarterly', days: [84, 98], months: 3 },
  { cycle: 'half-yearly', days: [170, 195], months: 6 },
  { cycle: 'yearly', days: [350, 380], months: 12 },
]

/** Kinds of everyday shopping that repeat but aren't subscriptions. */
const EVERYDAY = new Set(['groceries', 'food', 'fuel', 'household', 'pharmacy', 'healthcare', 'transfers', 'sip'])

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
const words = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length >= 4)

const DISMISSED = 'life-maintenance:sub-suggestions-dismissed'
export function dismissedSuggestions(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}
export function dismissSuggestion(key: string) {
  const all = dismissedSuggestions()
  all.add(key)
  localStorage.setItem(DISMISSED, JSON.stringify([...all]))
}

export function suggestSubscriptions(data: Pick<AppData, 'upiTransactions' | 'subscriptions' | 'bills'>, today: ISODate, dismissed = new Set<string>()): SubSuggestion[] {
  const txs = data.upiTransactions.filter(
    (t) => t.direction === 'debit' && t.reviewStatus !== 'excluded' && !t.linkedPaymentId && t.date >= addDays(today, -400) && t.date <= today,
  )
  // Group by service (a known one) or by merchant.
  const groups = new Map<string, { known?: [string, SubscriptionCategory]; list: UpiTransaction[] }>()
  for (const t of txs) {
    const text = `${t.merchantNormalised} ${t.merchantRaw}`.toUpperCase()
    const hit = KNOWN.find(([re]) => re.test(text))
    if (!hit && EVERYDAY.has(t.category)) continue
    const key = hit ? `known:${hit[1]}` : `m:${t.merchantNormalised.toUpperCase()}`
    const g = groups.get(key) ?? { known: hit ? [hit[1], hit[2]] : undefined, list: [] }
    g.list.push(t)
    groups.set(key, g)
  }

  // Already tracked: a subscription with the same name, or a bill paid to this merchant.
  const trackedWords = new Set([...data.subscriptions.filter((s) => s.status !== 'cancelled').flatMap((s) => words(s.name)), ...data.bills.flatMap((b) => words(b.name))])
  const billUpi = data.bills.map((b) => b.payeeUpiId?.toUpperCase()).filter(Boolean) as string[]

  const out: SubSuggestion[] = []
  for (const [key, g] of groups) {
    if (dismissed.has(key)) continue
    const list = g.list.sort((a, b) => a.date.localeCompare(b.date))
    const last = list[list.length - 1]
    const name = g.known?.[0] ?? titleCase(last.merchantNormalised || last.merchantRaw)
    const text = `${last.merchantNormalised} ${last.merchantRaw}`.toUpperCase()
    if (words(name).some((w) => trackedWords.has(w)) || billUpi.some((u) => text.includes(u))) continue

    const amounts = list.map((t) => t.amount)
    const price = last.amount
    const steady = amounts.every((a) => Math.abs(a - median(amounts)) <= median(amounts) * 0.1)
    const gaps = list.slice(1).map((t, i) => diffDays(list[i].date, t.date))
    const gap = gaps.length ? median(gaps) : undefined
    const fit = gap === undefined ? undefined : CYCLES.find((c) => gap >= c.days[0] && gap <= c.days[1])

    if (g.known) {
      // A known service: one recent payment is enough (taken as monthly), more tell the cycle.
      if (gap !== undefined && !fit) continue
      if (gap === undefined && diffDays(last.date, today) > 40) continue
    } else {
      // Anything else needs a steady small amount, three times or more, on a rhythm.
      if (list.length < 3 || !fit || !steady || price > 5000) continue
    }
    const c = fit ?? CYCLES[0]
    // Still going: the last payment isn't long overdue for its next one.
    if (diffDays(last.date, today) > c.days[1] + 10) continue
    let next = addMonths(last.date, c.months)
    while (next < today) next = addMonths(next, c.months)
    out.push({ key, name, category: g.known?.[1] ?? 'other', price, cycle: c.cycle, last: last.date, next, count: list.length, txIds: list.map((t) => t.id) })
  }
  return out.sort((a, b) => b.last.localeCompare(a.last))
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
