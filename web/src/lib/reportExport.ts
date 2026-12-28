import type { AppData, Id, ISODate } from '../types'
import { formatDateLong, formatMonth } from './dates'
import { incomeKindLabel, money } from './format'
import { countsIn } from './income'
import { categoryMessage, headline, monthReport, planCategory, savedTrend, spendsIn, type SpendSource } from './plan'
import { downloadXlsx, excelFileName, type Cell, type SheetSpec } from './xlsx'

const sourceLabel: Record<SpendSource, string> = {
  bill: 'Bill payment',
  subscription: 'Subscription',
  fuel: 'Fuel log',
  service: 'Vehicle service',
  upi: 'UPI statement',
  manual: 'Added by hand',
}

const good = (v: number): Cell => ({ v, tone: 'good' })
const bad = (v: number): Cell => ({ v, tone: 'bad' })
/** Green when it's money kept, red when it's money short. */
const signed = (v: number | undefined): Cell => (v === undefined ? '' : v > 0 ? good(v) : v < 0 ? bad(v) : v)
const pct = (part: number, whole: number) => (whole ? part / whole : '')

/**
 * The monthly report as one Excel workbook: a summary, each category against its plan, the
 * subcategories, every spend, the money that came in and the last 12 months.
 */
export function exportMonthlyReport(data: AppData, month: string, today: ISODate, userId?: Id) {
  const r = monthReport(data, month, today, userId)
  const name = (id: Id | undefined) => data.users.find((u) => u.id === id)?.name ?? (id ? 'Former member' : '')
  const scope = userId ? name(userId) : 'Household'
  const monthName = formatMonth(`${month}-01`)
  const household = data.household?.name
  const notes = [
    [household, scope === 'Household' ? 'whole household' : `${scope} only`].filter(Boolean).join(' · '),
    `Exported from KleanAspect on ${formatDateLong(today)}${r.current ? ' · the month is still running' : ''}`,
  ]
  const hasIncome = r.earners.some((e) => e.amount !== undefined) || r.otherIncome > 0
  const sheets: SheetSpec[] = []

  // Summary
  const summary: Cell[][] = [
    ['Headline', headline(r, money, hasIncome).text, ''],
    ...r.earners.map((e): Cell[] => [`Salary · ${name(e.userId)}`, e.amount ?? '', e.amount === undefined ? 'Not set yet' : e.amount === 0 ? 'No income of their own' : '']),
    ['Other income', r.otherIncome, 'Rent, freelance, interest and more from the Income page'],
    [{ v: 'Total income', tone: 'bold' }, { v: r.income, tone: 'bold' }, ''],
    [{ v: 'Total spent', tone: 'bold' }, { v: r.spent, tone: 'bold' }, `${r.categories.filter((c) => c.spent).length} categories`],
    [{ v: hasIncome ? (r.saved >= 0 ? 'Saved' : 'Overspent') : 'Saved', tone: 'bold' }, hasIncome ? signed(r.saved) : '', hasIncome ? 'Income − spent' : 'No income set'],
    ['Saved % of income', hasIncome && r.income ? `${Math.round((r.saved / r.income) * 100)}%` : '', ''],
    ['Put into savings & SIPs', r.putAside, 'Part of what was saved'],
  ]
  if (!userId) {
    const planned = r.categories.filter((c) => c.planned !== undefined)
    const plannedSpent = planned.reduce((s, c) => s + c.spent, 0)
    summary.push(
      ['Planned spending', r.planned, `${planned.length} categories planned`],
      ['Spent in planned categories', plannedSpent, ''],
      ['Under (+) / over (−) the plan', signed(r.planned - plannedSpent), ''],
      ['Spent outside the plan', r.spent - plannedSpent, 'Categories with no plan, just tracked'],
    )
  }
  summary.push(['Month gone', `${Math.round(r.progress * 100)}%`, r.current ? 'The month is still running' : 'Full month'])
  sheets.push({
    name: 'Summary',
    title: `Monthly report · ${monthName} · ${scope}`,
    notes,
    columns: [{ header: 'Item', width: 30 }, { header: 'Amount', type: 'money', width: 18 }, { header: 'Note', width: 48 }],
    rows: summary,
  })

  // Categories
  sheets.push({
    name: 'Categories',
    title: `Categories · ${monthName} · ${scope}`,
    notes,
    columns: [
      { header: 'Category', width: 22 },
      { header: 'Planned', type: 'money', total: true },
      { header: 'Spent', type: 'money', total: true },
      { header: 'Saved (+) / over (−)', type: 'money', total: true, width: 20 },
      { header: '% of plan used', type: 'percent' },
      { header: 'Share of spending', type: 'percent' },
      { header: 'Last month', type: 'money', total: true },
      { header: 'Change vs last month', type: 'money', total: true, width: 20 },
      { header: 'Status', width: 16 },
      { header: 'Message', width: 70 },
    ],
    totalLabel: 'Total',
    rows: r.categories.map((c) => {
      const info = planCategory[c.category]
      const msg = categoryMessage(c, month, r.progress, money)
      const status =
        c.planned === undefined ? 'Not planned' : c.diff! < 0 ? 'Over plan' : r.current ? 'Within plan so far' : c.diff! > 0 ? 'Saved' : 'Spot on'
      return [
        info.label,
        c.planned ?? '',
        c.spent,
        signed(c.diff),
        c.planned ? c.spent / c.planned : '',
        pct(c.spent, r.spent),
        c.lastMonth,
        c.spent - c.lastMonth,
        { v: status, tone: status === 'Over plan' ? 'bad' : status === 'Saved' ? 'good' : undefined },
        msg?.text ?? '',
      ]
    }),
  })

  // Subcategories
  sheets.push({
    name: 'Subcategories',
    title: `Subcategories · ${monthName} · ${scope}`,
    notes,
    columns: [
      { header: 'Category', width: 22 },
      { header: 'Subcategory', width: 28 },
      { header: 'Spent', type: 'money', total: true },
      { header: 'Share of category', type: 'percent' },
      { header: 'Payments', type: 'number', total: true },
    ],
    totalLabel: 'Total',
    rows: r.categories.flatMap((c) =>
      c.subs.map((s): Cell[] => [
        planCategory[c.category].label,
        s.label,
        s.spent,
        pct(s.spent, c.spent),
        c.spends.filter((x) => (x.subId ?? `label:${x.subLabel}`) === s.id).length,
      ]),
    ),
  })

  // Every spend
  const spends = spendsIn(data, month)
    .filter((s) => !userId || s.userId === userId)
    .sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount)
  sheets.push({
    name: 'All spends',
    title: `Every spend · ${monthName} · ${scope}`,
    notes,
    columns: [
      { header: 'Date', type: 'date' },
      { header: 'Category', width: 20 },
      { header: 'Subcategory', width: 24 },
      { header: 'Description', width: 36 },
      { header: 'Amount', type: 'money', total: true },
      { header: 'Paid by', width: 16 },
      { header: 'Recorded from', width: 16 },
    ],
    totalLabel: `${spends.length} spends`,
    rows: spends.map((s) => [s.date, planCategory[s.category].label, s.subLabel, s.title, s.amount, name(s.userId), sourceLabel[s.source]]),
  })

  // Income
  const day = r.current ? today : `${month}-15`
  const others = data.incomes.filter((i) => countsIn(i, day) && (!userId ? r.earners.some((e) => e.userId === i.receivedByUserId) : i.receivedByUserId === userId))
  sheets.push({
    name: 'Income',
    title: `Income · ${monthName} · ${scope}`,
    notes,
    columns: [
      { header: 'Source', width: 28 },
      { header: 'Kind', width: 18 },
      { header: 'Person', width: 16 },
      { header: 'Amount', type: 'money', total: true },
      { header: 'Received on', type: 'date' },
      { header: 'Repeats monthly' },
      { header: 'Notes', width: 30 },
    ],
    totalLabel: 'Total income',
    rows: [
      ...r.earners.map((e): Cell[] => ['Salary', 'Salary', name(e.userId), e.amount ?? '', '', true, e.amount === undefined ? 'Salary not set yet' : e.amount === 0 ? 'No income of their own' : '']),
      ...others.map((i): Cell[] => [i.source, incomeKindLabel[i.kind], name(i.receivedByUserId), i.amount, i.receivedOn, i.repeatsMonthly, i.notes ?? '']),
    ],
  })

  // The last 12 months
  const trend = savedTrend(data, month, today, 12, userId)
  sheets.push({
    name: '12-month trend',
    title: `Last 12 months · ${scope}`,
    notes,
    columns: [
      { header: 'Month', width: 14 },
      { header: 'Income', type: 'money', total: true },
      { header: 'Spent', type: 'money', total: true },
      { header: 'Saved (+) / over (−)', type: 'money', total: true, width: 20 },
      { header: 'Saved % of income', type: 'percent' },
    ],
    totalLabel: '12 months',
    rows: trend.slice(Math.max(0, trend.findIndex((t) => t.spent > 0))).map((t) => [formatMonth(`${t.month}-01`), t.income, t.spent, signed(t.saved), pct(t.saved, t.income)]),
  })

  downloadXlsx(excelFileName('Monthly report', scope, monthName), sheets, { title: `Monthly report ${monthName}` })
}
