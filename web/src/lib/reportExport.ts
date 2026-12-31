import type { AppData, Id, ISODate } from '../types'
import { formatDate, formatDateLong, formatMonth } from './dates'
import { incomeKindLabel, money, savingsKindLabel } from './format'
import { countsIn } from './income'
import { findDoubleCounts } from './matching'
import { categoryMessage, everyLabel, headline, monthReport, planCategory, savedTrend, spendsIn, type SpendSource } from './plan'
import { downloadXlsx, excelFileName, type Cell, type SheetSpec } from './xlsx'
import { isOpening } from './sip'
import { sipPayments } from './savingsMatch'
import { upiCategoryLabel } from './upi'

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
  const inMonth = (d: ISODate) => d.startsWith(month)
  const mine = (id: Id) => !userId || id === userId

  // Savings & SIPs, line by line. The same money as "Put into savings & SIPs" (plan.savedInto): goal contributions
  // less withdrawals, and SIP payments on a UPI statement that no savings entry stands for (savingsMatch.sipPayments).
  const goals = new Map(data.savingsGoals.map((g) => [g.id, g]))
  const saved = data.savingsTransactions.filter((t) => inMonth(t.date) && !isOpening(t) && mine(t.byUserId)).sort((a, b) => a.date.localeCompare(b.date))
  const sipUpi = sipPayments(data, month, userId)

  // Money out that isn't spending or saving: transfers to your own account, payments left out of the totals, and
  // ones not sorted yet (they count once they get a category). Bill payments made by UPI are in "All spends".
  const notSpending = data.upiTransactions
    .filter((t) => inMonth(t.date) && t.direction === 'debit' && !t.linkedPaymentId && mine(t.paidByUserId))
    .filter((t) => t.category === 'transfers' || t.reviewStatus !== 'confirmed')
    .sort((a, b) => a.date.localeCompare(b.date))
  const why = (t: (typeof notSpending)[number]) =>
    t.reviewStatus === 'excluded' ? 'Left out of the totals' : t.category === 'transfers' ? 'Transfer, not spending' : 'Not sorted yet: counts once it has a category'
  const notSpendingTotal = notSpending.reduce((s, t) => s + t.amount, 0)

  // Summary
  const summary: Cell[][] = [
    ['Headline', headline(r, money, hasIncome).text, ''],
    ...r.earners.map((e): Cell[] => [`Salary · ${name(e.userId)}`, e.amount ?? '', e.amount === undefined ? 'Not set yet' : e.amount === 0 ? 'No income of their own' : '']),
    ['Other income', r.otherIncome, 'Rent, freelance, interest and more from the Income page'],
    [{ v: 'Total income', tone: 'bold' }, { v: r.income, tone: 'bold' }, ''],
    [{ v: 'Total spent', tone: 'bold' }, { v: r.spent, tone: 'bold' }, `${r.categories.filter((c) => c.spent).length} categories`],
    ...(r.unpaid > 0 ? [['Bills still unpaid', r.unpaid, `Due in ${monthName}, not paid yet: they count in ${monthName}, whenever they're paid`] as Cell[]] : []),
    [{ v: hasIncome ? (r.saved >= 0 ? 'Saved' : 'Overspent') : 'Saved', tone: 'bold' }, hasIncome ? signed(r.saved) : '', hasIncome ? (r.unpaid > 0 ? 'Income − spent − bills still unpaid' : 'Income − spent') : 'No income set'],
    ['Saved % of income', hasIncome && r.income ? `${Math.round((r.saved / r.income) * 100)}%` : '', ''],
    ['Put into savings & SIPs', r.putAside, 'Part of what was saved: line by line in "Savings & SIPs"'],
    ['Not spending', notSpendingTotal, 'Transfers, payments left out and ones not sorted yet: see "Not spending"'],
    [{ v: 'Money out this month', tone: 'bold' }, { v: r.spent + r.putAside + notSpendingTotal, tone: 'bold' }, 'Spent + into savings & SIPs + not spending: everything that went out'],
  ]
  if (r.current && hasIncome)
    summary.push(
      ['Still due by month end', r.due, `This month's unpaid bills, renewals and savings instalments${r.overdueEarlier.total > 0 ? ` (and ${money(Math.round(r.overdueEarlier.total))} overdue from earlier months, counted there)` : ''}`],
      [{ v: r.left >= 0 ? 'Left this month' : 'Short this month', tone: 'bold' }, signed(r.left), 'Income − spent − into savings − still due (same as the dashboard)'],
    )
  const doubles = findDoubleCounts(data, month).filter((d) => !userId || d.tx.paidByUserId === userId)
  if (doubles.length)
    summary.push([
      { v: 'May be counted twice', tone: 'bad' },
      doubles.reduce((s, d) => s + d.tx.amount, 0),
      `${doubles.length} UPI payment${doubles.length > 1 ? 's look' : ' looks'} like a bill already marked paid: see the "Counted twice?" tab`,
    ])
  if (!userId) {
    // Lines that cover several months are judged over their own period, so the month's comparison uses the monthly ones.
    const planned = r.categories.filter((c) => c.planned !== undefined && !c.period)
    const yearly = r.categories.filter((c) => c.period)
    const plannedSpent = planned.reduce((s, c) => s + c.spent, 0)
    const monthlyPlan = planned.reduce((s, c) => s + (c.planned ?? 0), 0)
    const yearlySpent = yearly.reduce((s, c) => s + c.spent, 0)
    summary.push(
      ['Planned spending (monthly lines)', monthlyPlan, `${planned.length} categories planned by the month`],
      ['Spent in those categories', plannedSpent, ''],
      ['Under (+) / over (−) the monthly plan', signed(monthlyPlan - plannedSpent), ''],
      ...(yearly.length
        ? [['Spent on categories planned over several months', yearlySpent, `${yearly.map((c) => `${planCategory[c.category].label} (${everyLabel(c.period!.every)})`).join(', ')}: each judged over its own period, see Categories`] as Cell[]]
        : []),
      ['Spent outside the plan', r.spent - plannedSpent - yearlySpent, 'Categories with no plan, just tracked'],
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
      { header: 'Planned this month', type: 'money', total: true, width: 18 },
      { header: 'Spent', type: 'money', total: true },
      { header: 'Saved (+) / over (−)', type: 'money', total: true, width: 20 },
      { header: '% of plan used', type: 'percent' },
      { header: 'Share of spending', type: 'percent' },
      { header: 'Last month', type: 'money', total: true },
      { header: 'Change vs last month', type: 'money', total: true, width: 20 },
      { header: 'How often', width: 16 },
      { header: 'Plan for the period', type: 'money', width: 18 },
      { header: 'Spent in the period', type: 'money', width: 18 },
      { header: 'Left in the period', type: 'money', width: 18 },
      { header: 'Status', width: 18 },
      { header: 'Message', width: 70 },
    ],
    totalLabel: 'Total',
    rows: r.categories.map((c) => {
      const info = planCategory[c.category]
      const msg = categoryMessage(c, month, r.progress, money)
      const status =
        c.planned === undefined
          ? 'Not planned'
          : c.diff! < 0
            ? c.period ? 'Over period plan' : 'Over plan'
            : c.period ? 'Within period plan' : r.current ? 'Within plan so far' : c.diff! > 0 ? 'Saved' : 'Spot on'
      return [
        info.label,
        c.planned !== undefined ? Math.round(c.planned) : '',
        c.spent,
        // A line every few months isn't saved or over in one month: see its period columns.
        c.period ? '' : signed(c.diff),
        c.period ? c.period.spent / c.period.plan : c.planned ? c.spent / c.planned : '',
        pct(c.spent, r.spent),
        c.lastMonth,
        c.spent - c.lastMonth,
        c.planned === undefined ? '' : everyLabel(c.period?.every ?? 1),
        c.period?.plan ?? '',
        c.period?.spent ?? '',
        c.period ? signed(c.period.plan - c.period.spent) : '',
        { v: status, tone: status.startsWith('Over') ? 'bad' : status === 'Saved' ? 'good' : undefined },
        msg?.text ?? '',
      ]
    }),
  })

  if (doubles.length)
    sheets.push({
      name: 'Counted twice?',
      title: `May be counted twice · ${monthName} · ${scope}`,
      notes: [...notes, 'Each UPI payment looks like a bill or subscription payment already recorded by hand. Mark it "Same payment" on the Monthly budget page so it counts once.'],
      columns: [
        { header: 'UPI date', type: 'date' },
        { header: 'UPI payment to', width: 30 },
        { header: 'UPI amount', type: 'money', total: true },
        { header: 'Recorded on', width: 26 },
        { header: 'Paid on', type: 'date' },
        { header: 'Recorded amount', type: 'money' },
        { header: 'Why it looks the same', width: 40 },
      ],
      totalLabel: 'Total',
      rows: doubles.map((d) => [d.tx.date, d.tx.merchantNormalised || d.tx.merchantRaw, d.tx.amount, d.name, d.payment.paidOn, d.payment.amount, d.reasons.join(', ')]),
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
      { header: 'Bill due', type: 'date' },
    ],
    totalLabel: `${spends.length} spends`,
    // A bill paid late or early is in the month it was due: its due date shows why.
    rows: spends.map((s) => [s.date, planCategory[s.category].label, s.subLabel, s.title, s.amount, name(s.userId), sourceLabel[s.source], s.dueDate && !s.dueDate.startsWith(s.date.slice(0, 7)) ? s.dueDate : '']),
  })

  // Savings & SIPs
  sheets.push({
    name: 'Savings & SIPs',
    title: `Savings & SIPs · ${monthName} · ${scope}`,
    notes,
    columns: [
      { header: 'Date', type: 'date' },
      { header: 'Goal or fund', width: 28 },
      { header: 'Kind', width: 16 },
      { header: 'What', width: 22 },
      { header: 'Amount', type: 'money', total: true },
      { header: 'By', width: 16 },
      { header: 'Note', width: 44 },
    ],
    totalLabel: 'Put into savings & SIPs',
    rows: [
      ...saved.map((t): Cell[] => {
        const g = goals.get(t.goalId)
        const kind = t.type === 'withdrawal' ? 'Withdrawal' : t.source === 'auto' ? 'Auto-debit instalment' : t.source === 'top-up' ? 'Top-up' : 'Instalment'
        const what = t.upiTransactionId ? `${kind} · paid by UPI` : kind
        return [t.date, g?.name ?? 'Deleted goal', g ? savingsKindLabel[g.kind] : '', what, t.type === 'withdrawal' ? bad(-t.amount) : t.amount, name(t.byUserId), t.note ?? '']
      }),
      ...sipUpi.map(({ tx: t, counted, entry, linked }): Cell[] => [
        t.date,
        t.merchantNormalised || t.merchantRaw,
        'SIP',
        'UPI payment',
        counted ? t.amount : '',
        name(t.paidByUserId),
        counted
          ? (t.note ?? '')
          : `Not counted again: it is the ${goals.get(entry!.goalId)?.name ?? 'savings'} instalment of ${formatDate(entry!.date)}${linked ? '' : ' (same amount)'}`,
      ]),
    ],
  })

  // Not spending
  sheets.push({
    name: 'Not spending',
    title: `Money out, not spending · ${monthName} · ${scope}`,
    notes,
    columns: [
      { header: 'Date', type: 'date' },
      { header: 'Paid to', width: 32 },
      { header: 'Category', width: 20 },
      { header: 'Amount', type: 'money', total: true },
      { header: 'Why it isn’t spending', width: 40 },
      { header: 'Paid by', width: 16 },
      { header: 'Note', width: 30 },
    ],
    totalLabel: `${notSpending.length} payments`,
    rows: notSpending.map((t): Cell[] => [t.date, t.merchantNormalised || t.merchantRaw, upiCategoryLabel[t.category], t.amount, why(t), name(t.paidByUserId), t.note ?? '']),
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
    rows: trend.filter((t) => t.started).map((t) => [formatMonth(`${t.month}-01`), t.income, t.spent, signed(t.saved), pct(t.saved, t.income)]),
  })

  downloadXlsx(excelFileName('Monthly report', scope, monthName), sheets, { title: `Monthly report ${monthName}` })
}
