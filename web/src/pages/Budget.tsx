import { ChevronDown, ChevronLeft, ChevronRight, Download, Eye, EyeOff, FileText, Share2, Link2, PieChart, Pencil, Plus, Target, Trash2, TrendingDown, TrendingUp, Wallet } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AddSpendModal, SubcategoryChips } from '../components/SpendForm'
import { MessageBanner } from '../components/BudgetTone'
import { toneStyle } from '../lib/toneStyle'
import { Avatar, Button, Card, CardHeader, EmptyState, Input, MoneyInput, PageHeader, PersonName, Tabs, cx, useConfirm } from '../components/ui'
import { canManage } from '../lib/ownership'
import { formatDate, formatMonth } from '../lib/dates'
import { money } from '../lib/format'
import {
  addMonths,
  alertPercent,
  everyChoices,
  everyLabel,
  spanLabel,
  typicalPeriodSpend,
  planRatio,
  categoryMessage,
  firstMonth,
  headline,
  monthOf,
  monthReport,
  monthlyShare,
  planLines,
  planCategories,
  planCategory,
  planFor,
  savedTrend,
  spendsIn,
  notSpendingGroups,
  subcategoriesOf,
  upiToPlan,
  type CategoryResult,
  type MonthReport,
  type PlanCategory,
  type SubGroup,
  type Tone,
} from '../lib/plan'
import { findDoubleCounts } from '../lib/matching'
import { exportMonthlyReport } from '../lib/reportExport'
import { downloadReportPdf, shareReportImage } from '../lib/reportImage'
import { useStore } from '../store/AppStore'
import type { Id } from '../types'

type Tab = 'report' | 'plan' | 'subcategories'

export function Budget() {
  const [params, setParams] = useSearchParams()
  const tab = (['report', 'plan', 'subcategories'].includes(params.get('tab') ?? '') ? params.get('tab') : 'report') as Tab
  const [adding, setAdding] = useState(false)
  return (
    <div>
      <PageHeader
        title="Monthly budget"
        description="Your salaries, your plan for each category, and what was saved or overspent each month."
        actions={
          <Button icon={Plus} onClick={() => setAdding(true)} className="max-lg:hidden">
            Add spend
          </Button>
        }
      />
      <div className="mb-6">
        <Tabs
          tabs={[
            { value: 'report', label: 'Monthly report' },
            { value: 'plan', label: 'Plan & income' },
            { value: 'subcategories', label: 'Subcategories' },
          ]}
          value={tab}
          onChange={(v) => setParams(v === 'report' ? {} : { tab: v }, { replace: true })}
        />
      </div>
      {tab === 'report' && <Report key={params.get('month') ?? ''} initialMonth={params.get('month') ?? undefined} />}
      {tab === 'plan' && (
        <PlanEditor
          key={params.get('month') ?? ''}
          forMonth={params.get('month') ?? undefined}
          // Back to the report of the month that was planned.
          onSaved={(m) => setParams(m ? { month: m } : {}, { replace: true })}
        />
      )}
      {tab === 'subcategories' && <Subcategories />}
      {adding && <AddSpendModal onClose={() => setAdding(false)} />}
    </div>
  )
}

// ---------------------------------------------------------------- Report

function Report({ initialMonth }: { initialMonth?: string }) {
  const { data, today } = useStore()
  const thisMonth = monthOf(today)
  const [month, setMonth] = useState(initialMonth && /^\d{4}-\d{2}$/.test(initialMonth) && initialMonth < thisMonth ? initialMonth : thisMonth)
  const [scope, setScope] = useState<'household' | Id>('household')
  const [addFor, setAddFor] = useState<PlanCategory | null>(null)
  const people = data.users.filter((u) => !data.household || data.household.members.some((m) => m.userId === u.id && m.status === 'active'))
  const userId = scope === 'household' ? undefined : scope
  const report = useMemo(() => monthReport(data, month, today, userId), [data, month, today, userId])
  const trend = useMemo(() => savedTrend(data, month, today, 6, userId), [data, month, today, userId])
  const startMonth = useMemo(() => maxMonth(firstMonth(data, today), addMonths(thisMonth, -24)), [data, today, thisMonth])
  const hasIncome = report.income > 0
  const noPlan = !userId && !planFor(data, month)
  const close = (alertPercent(data.settings) || 80) / 100
  const top = headline(report, money, hasIncome)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setMonth(addMonths(month, -1))} disabled={month <= startMonth} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="Previous month">
            <ChevronLeft className="size-5" />
          </button>
          <h2 className="min-w-40 text-center text-lg font-semibold text-slate-900" aria-live="polite">
            {formatMonth(`${month}-01`)}
          </h2>
          <button type="button" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= thisMonth} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="Next month">
            <ChevronRight className="size-5" />
          </button>
          {month !== thisMonth && (
            <button type="button" onClick={() => setMonth(thisMonth)} className="ml-1 text-sm font-medium text-brand-600 hover:text-brand-700">
              This month
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {people.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Whose money">
            <ScopeChip active={scope === 'household'} onClick={() => setScope('household')}>
              Household
            </ScopeChip>
            {people.map((u) => (
              <ScopeChip key={u.id} active={scope === u.id} onClick={() => setScope(u.id)}>
                <Avatar userId={u.id} size="xs" />
                {u.id === data.currentUserId ? 'Just me' : u.name.split(' ')[0]}
              </ScopeChip>
            ))}
          </div>
        )}
          <Button variant="secondary" icon={Download} onClick={() => exportMonthlyReport(data, month, today, userId)} title="Download this month's report as an Excel file" aria-label="Export to Excel">
            <span className="hidden sm:inline">Export to </span>Excel
          </Button>
          <Button variant="secondary" icon={Share2} onClick={() => void shareReportImage(data, month, today, userId)} title="Share this month's report as a picture (WhatsApp, email…)" aria-label="Share as picture">
            <span className="hidden sm:inline">Share as </span><span className="sm:hidden">Picture</span><span className="hidden sm:inline">picture</span>
          </Button>
          <Button variant="secondary" icon={FileText} onClick={() => void downloadReportPdf(data, month, today, userId)} title="Download this month's report as a one-page PDF">
            PDF
          </Button>
        </div>
      </div>

      <MessageBanner message={top} />
      <DoubleCounts month={month} userId={userId} />

      <div className={cx('grid grid-cols-2 gap-3 sm:gap-4', hasIncome && 'sm:grid-cols-3')}>
        {hasIncome && <IncomeTile report={report} className="col-span-2 sm:col-span-1" />}
        <Tile label={report.current ? 'Spent so far' : 'Spent'} value={money(Math.round(report.spent))} icon={TrendingDown} tone="text-slate-900" iconTone="bg-orange-50 text-orange-600">
          {hasIncome ? `${report.income ? Math.round((report.spent / report.income) * 100) : 0}% of income` : lastMonthLine(report, trend)}
        </Tile>
        {hasIncome ? (
          report.current ? (
            <Tile
              label={report.left >= 0 ? 'Left this month' : 'Short this month'}
              value={money(Math.abs(Math.round(report.left)))}
              icon={TrendingUp}
              tone={report.left >= 0 ? 'text-emerald-600' : 'text-rose-600'}
              iconTone={report.left >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}
            >
              {leftLine(report)}
            </Tile>
          ) : (
            <Tile
              label={report.saved >= 0 ? 'Saved' : 'Short'}
              value={money(Math.abs(Math.round(report.saved)))}
              icon={TrendingUp}
              tone={report.saved >= 0 ? 'text-emerald-600' : 'text-rose-600'}
              iconTone={report.saved >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}
            >
              {report.unpaid > 0
                ? `Income minus spending and ${money(Math.round(report.unpaid))} of bills still unpaid`
                : report.putAside > 0
                  ? `Income minus spending; ${money(Math.round(report.putAside))} of it into savings & SIPs`
                  : 'Income minus spending'}
            </Tile>
          )
        ) : (
          <Tile label="Income" value="None" icon={Wallet} tone="text-slate-500" iconTone="bg-slate-100 text-slate-500">
            {userId ? 'No salary of their own: just tracking spending.' : <Link to="?tab=plan" className="font-medium text-brand-600">Add salaries</Link>}
          </Tile>
        )}
      </div>

      <UnpaidNote report={report} />

      {hasIncome && report.spent > 0 && <SpendBar report={report} />}

      {noPlan && (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <Target className="size-5" />
          </span>
          <div className="flex-1">
            <p className="font-medium text-slate-900">No plan for this month yet</p>
            <p className="text-sm text-slate-500">Type what you mean to spend on groceries, food, fuel… and see each month what was saved or overspent.</p>
          </div>
          <Link to="?tab=plan" className="inline-flex shrink-0 items-center justify-center rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">
            Plan your month
          </Link>
        </Card>
      )}

      <Card>
        <CardHeader
          title="By category"
          subtitle={userId ? 'Compared with the month before' : 'Spent against the plan'}
          icon={PieChart}
          action={
            !userId && month < thisMonth ? (
              <Link to={`?tab=plan&month=${month}`} className="text-sm font-medium text-brand-600 hover:text-brand-700">
                Change plan for {formatMonth(`${month}-01`).split(' ')[0]}
              </Link>
            ) : undefined
          }
        />
        {report.categories.length ? (
          <ul className="divide-y divide-slate-100">
            {report.categories
              .slice()
              .sort((a, b) => rank(a, close) - rank(b, close) || b.spent - a.spent)
              .map((c) => (
                <CategoryRow key={c.category} result={c} report={report} onAdd={() => setAddFor(c.category)} />
              ))}
          </ul>
        ) : (
          <EmptyState icon={PieChart} title="Nothing spent this month">
            Bills, subscriptions, fuel and UPI payments show up here as they’re recorded. Use “Add spend” for cash.
          </EmptyState>
        )}
      </Card>

      <TrendCard trend={trend} current={month} hasIncome={hasIncome} onPick={setMonth} />
      {addFor && <AddSpendModal initialCategory={addFor} onClose={() => setAddFor(null)} />}
    </div>
  )
}

/** Over plan first, then close to it, then the rest by amount. */
function rank(c: CategoryResult, close: number) {
  if (c.diff !== undefined && c.diff < 0) return 0
  if (c.planned !== undefined && planRatio(c) >= close) return 1
  if (c.planned) return 2
  return 3
}

/**
 * Bills belong to the month they're due. A past month names what is still unpaid of its own bills; the running
 * month names bills overdue from earlier months, which count there and not here.
 */
function UnpaidNote({ report: r }: { report: MonthReport }) {
  const monthName = formatMonth(`${r.month}-01`)
  const text = r.current
    ? r.overdueEarlier.total > 0 &&
      `${money(Math.round(r.overdueEarlier.total))} overdue from earlier months (${r.overdueEarlier.count} bill${r.overdueEarlier.count === 1 ? '' : 's'}). It counts in the month it was due, not in ${monthName}.`
    : r.unpaid > 0 && `${money(Math.round(r.unpaid))} of ${monthName}’s bills is still unpaid. It counts in ${monthName}, whenever it’s paid.`
  if (!text) return null
  return (
    <p className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800" role="note">
      {text}{' '}
      <Link to="/bills" className="font-medium underline">
        See bills
      </Link>
    </p>
  )
}

/** What "Left this month" is: the same number as the dashboard's. */
function leftLine(r: MonthReport) {
  const parts = [`${money(Math.round(r.spent))} spent`]
  if (r.putAside > 0) parts.push(`${money(Math.round(r.putAside))} into savings`)
  if (r.due > 0) parts.push(`${money(Math.round(r.due))} still due`)
  return `Income − ${parts.join(' − ')}`
}

/** UPI payments that look like a bill payment already recorded: the same money counted twice. */
function DoubleCounts({ month, userId }: { month: string; userId?: Id }) {
  const { data, linkUpiToPayment, dismissUpiMatches } = useStore()
  const all = useMemo(() => findDoubleCounts(data, month), [data, month])
  const list = all.filter((d) => !userId || d.tx.paidByUserId === userId)
  if (!list.length) return null
  const total = list.reduce((s, d) => s + d.tx.amount, 0)
  return (
    <Card className="border-l-4 border-l-amber-400">
      <CardHeader
        title={`${money(Math.round(total))} may be counted twice`}
        subtitle={`${list.length === 1 ? 'This UPI payment looks' : `These ${list.length} UPI payments look`} like a bill already marked paid. Say if it's the same money so it counts once.`}
        icon={Link2}
        action={
          list.length > 1 ? (
            <Button size="sm" variant="secondary" onClick={() => list.forEach((d) => linkUpiToPayment(d.tx.id, d.payment.id))}>
              All the same
            </Button>
          ) : undefined
        }
      />
      <ul className="divide-y divide-slate-100">
        {list.map((d) => (
          <li key={d.tx.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
              <p className="text-slate-800">
                <span className="font-semibold">{money(d.tx.amount)}</span> to <span className="font-medium">{d.tx.merchantNormalised || d.tx.merchantRaw}</span>
                <span className="text-slate-500"> on {formatDate(d.tx.date)} (UPI)</span>
              </p>
              <p className="mt-0.5 text-slate-600">
                and {money(d.payment.amount)} paid on <span className="font-medium">{d.name}</span>
                <span className="text-slate-500"> on {formatDate(d.payment.paidOn)}</span>
              </p>
              <p className="mt-0.5 text-xs text-slate-400">{d.reasons.join(' · ')}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button size="sm" onClick={() => linkUpiToPayment(d.tx.id, d.payment.id)}>
                Same payment
              </Button>
              <Button size="sm" variant="ghost" onClick={() => dismissUpiMatches([d.tx.id])}>
                Not the same
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** The later of two "YYYY-MM" months. */
const maxMonth = (a: string, b: string) => (a > b ? a : b)

function lastMonthLine(r: MonthReport, trend: { month: string; spent: number }[]) {
  const before = trend[trend.length - 2]
  if (!before?.spent) return 'No spending recorded the month before'
  const change = r.spent - before.spent
  if (r.current) return `${money(Math.round(before.spent))} last month`
  return change <= 0 ? `${money(Math.round(-change))} less than last month 👍` : `${money(Math.round(change))} more than last month`
}

function ScopeChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full py-1 pl-1.5 pr-3 text-sm font-medium ring-1 ring-inset transition-colors first:pl-3',
        active ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
      )}
    >
      {children}
    </button>
  )
}

function Tile({ label, value, icon: Icon, tone, iconTone, children, className }: { label: string; value: string; icon: typeof Wallet; tone: string; iconTone: string; children?: ReactNode; className?: string }) {
  return (
    <Card className={cx('p-4', className)}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className={cx('rounded-lg p-1.5', iconTone)}>
          <Icon className="size-4" />
        </span>
      </div>
      <p className={cx('tabular mt-2 text-xl font-semibold tracking-tight sm:text-2xl', tone)}>{value}</p>
      {children && <p className="mt-1 text-xs text-slate-500">{children}</p>}
    </Card>
  )
}

function IncomeTile({ report, className }: { report: MonthReport; className?: string }) {
  return (
    <Tile className={className} label="Income" value={money(Math.round(report.income))} icon={Wallet} tone="text-slate-900" iconTone="bg-brand-50 text-brand-600">
      {report.earners
        .filter((e) => e.amount !== undefined)
        .map((e, i) => (
          <span key={e.userId}>
            {i > 0 && ' + '}
            <PersonName userId={e.userId} /> {e.amount ? money(e.amount) : '(no income)'}
          </span>
        ))}
      {report.otherIncome > 0 && <span> + {money(Math.round(report.otherIncome))} other</span>}
    </Tile>
  )
}

/** Where the income went: one coloured segment per category, then what's left in green. */
function SpendBar({ report }: { report: MonthReport }) {
  const total = Math.max(report.income, report.spent)
  const pct = (n: number) => `${(n / total) * 100}%`
  const parts = report.categories.filter((c) => c.spent > 0).sort((a, b) => b.spent - a.spent)
  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between text-sm">
        <p className="font-medium text-slate-700">Where the money went</p>
        <p className="text-slate-500">
          {money(Math.round(report.spent))} of {money(Math.round(report.income))}
        </p>
      </div>
      <div className="mt-3 flex h-3.5 overflow-hidden rounded-full bg-slate-100">
        {parts.map((c) => (
          <div key={c.category} className={cx(planCategory[c.category].color, 'border-r border-white/60 last:border-0')} style={{ width: pct(c.spent) }} title={`${planCategory[c.category].label}: ${money(Math.round(c.spent))}`} />
        ))}
        {report.current ? (
          <>
            {report.putAside > 0 && <div className="bg-emerald-600" style={{ width: pct(Math.min(report.putAside, Math.max(0, report.saved))) }} title={`Into savings: ${money(Math.round(report.putAside))}`} />}
            {report.due > 0 && <div className="bg-slate-300" style={{ width: pct(Math.min(report.due, Math.max(0, report.saved - report.putAside))) }} title={`Still due: ${money(Math.round(report.due))}`} />}
            {report.left > 0 && <div className="bg-emerald-300" style={{ width: pct(report.left) }} title={`Left: ${money(Math.round(report.left))}`} />}
          </>
        ) : (
          report.saved > 0 && <div className="bg-emerald-300" style={{ width: pct(report.saved) }} title={`Not spent: ${money(Math.round(report.saved))}`} />
        )}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
        {parts.slice(0, 7).map((c) => (
          <li key={c.category} className="flex items-center gap-1.5">
            <span className={cx('size-2 rounded-full', planCategory[c.category].color)} />
            {planCategory[c.category].label}
          </li>
        ))}
        {report.current && report.putAside > 0 && (
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-emerald-600" />
            Into savings
          </li>
        )}
        {report.current && report.due > 0 && (
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-slate-300" />
            Still due
          </li>
        )}
        {(report.current ? report.left : report.saved) > 0 && (
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-emerald-300" />
            {report.current ? 'Left this month' : 'Saved'}
          </li>
        )}
      </ul>
    </Card>
  )
}

function CategoryRow({ result: c, report, onAdd }: { result: CategoryResult; report: MonthReport; onAdd: () => void }) {
  const [open, setOpen] = useState(false)
  const info = planCategory[c.category]
  const { data } = useStore()
  const msg = categoryMessage(c, report.month, report.progress, money)
  const ratio = planRatio(c)
  // "Close to the plan" is where the household's budget alerts start (80% when they're off).
  const close = (alertPercent(data.settings) || 80) / 100
  const barTone: Tone = c.planned === undefined ? 'even' : ratio > 1 ? 'over' : !report.current && !c.period ? 'saved' : ratio >= close ? 'warn' : 'on-track'
  return (
    <li>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-slate-50/70 sm:px-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-lg" aria-hidden>
          {info.emoji}
        </span>
        <span className="min-w-0 flex-1">
          {/* The amount drops under the name when both don't fit, instead of cutting the name short. */}
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="flex min-w-0 items-center gap-2 font-medium text-slate-900">
              <span className={cx('size-2 shrink-0 rounded-full', info.color)} />
              <span className="break-words">{info.label}</span>
            </span>
            <span className="tabular shrink-0 text-sm">
              <span className={cx('font-semibold', barTone === 'over' ? 'text-rose-600' : 'text-slate-900')}>{money(Math.round(c.spent))}</span>
              {c.period ? (
                <span className="text-slate-500"> this month</span>
              ) : c.planned !== undefined ? (
                <span className="text-slate-500"> / {money(c.planned)} plan</span>
              ) : (
                <span className="text-slate-500"> spent</span>
              )}
            </span>
          </span>
          {c.planned !== undefined ? (
            <>
              <span className="mt-2 block h-2 overflow-hidden rounded-full bg-slate-100">
                <span className={cx('block h-full rounded-full', toneStyle[barTone].bar)} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
              </span>
              {c.period && (
                <span className="mt-1 block text-xs text-slate-500">
                  Plan {money(c.period.plan)} {everyLabel(c.period.every)}: {money(Math.round(c.period.spent))} used in the last {spanLabel(c.period.every)}
                </span>
              )}
            </>
          ) : (
            <span className="mt-1 block text-xs text-slate-400">{report.scope === 'household' ? 'Not in the plan yet: just tracked' : c.lastMonth ? `${money(Math.round(c.lastMonth))} last month` : 'Nothing the month before'}</span>
          )}
          {msg && <span className={cx('mt-1.5 block text-xs font-medium', toneStyle[msg.tone].text)}>{msg.text}</span>}
        </span>
        <ChevronDown className={cx('mt-2.5 size-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-4 bg-slate-50/60 px-4 pb-4 pt-1 sm:pl-[4.75rem] sm:pr-5">
          {c.subs.length > 0 && (
            <ul className="space-y-2">
              {c.subs.map((s) => (
                <li key={s.id} className="text-sm">
                  <div className="flex justify-between gap-3">
                    <span className={cx(s.label === 'Not sorted' ? 'text-slate-400 italic' : 'text-slate-700')}>{s.label}</span>
                    <span className="tabular text-slate-900">{money(Math.round(s.spent))}</span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-200/70">
                    <div className={cx('h-full rounded-full', info.color)} style={{ width: `${(s.spent / Math.max(c.spent, 1)) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {c.spends.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">Latest</p>
              <ul className="divide-y divide-slate-200/70 text-sm">
                {c.spends.slice(0, 5).map((s) => (
                  <li key={s.key} className="flex justify-between gap-3 py-1.5">
                    <span className="min-w-0 truncate text-slate-600">
                      {s.title} <span className="text-slate-400">· {formatDate(s.date)}</span>
                    </span>
                    <span className="tabular shrink-0 text-slate-900">{money(s.amount)}</span>
                  </li>
                ))}
              </ul>
              {c.spends.length > 5 && <p className="mt-1 text-xs text-slate-400">and {c.spends.length - 5} more</p>}
            </div>
          )}
          {c.planned === undefined && report.scope === 'household' && (
            <Link to="?tab=plan" className="inline-flex text-sm font-medium text-brand-600 hover:text-brand-700">
              Set a plan for {info.noun} →
            </Link>
          )}
          {report.current && c.category !== 'subscriptions' && (
            <Button size="sm" variant="secondary" icon={Plus} onClick={onAdd}>
              Add a {info.noun} spend
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

function TrendCard({ trend: all, current, hasIncome, onPick }: { trend: { month: string; income: number; spent: number; saved: number; hasData: boolean; started: boolean }[]; current: string; hasIncome: boolean; onPick: (m: string) => void }) {
  // Only the months since the household started (a new account has just this month).
  const trend = all.filter((t) => t.started)
  const before = trend.length - 1
  const value = (t: (typeof trend)[number]) => (hasIncome ? t.saved : t.spent)
  const max = Math.max(1, ...trend.map((t) => Math.abs(value(t))))
  const saved = trend.filter((t) => t.hasData && t.month !== trend[trend.length - 1].month).reduce((s, t) => s + t.saved, 0)
  return (
    <Card>
      <CardHeader title={hasIncome ? 'Saved each month' : 'Spent each month'} subtitle={hasIncome && saved > 0 ? `${money(Math.round(saved))} saved in the ${before === 1 ? 'month' : `${before} months`} before` : trend.length === 1 ? 'Months will add up here as you go' : `The last ${trend.length} months`} icon={TrendingUp} />
      <div className="flex h-44 items-end gap-2 px-5 pb-4 pt-6 sm:gap-4">
        {trend.map((t) => {
          const v = value(t)
          const h = t.hasData ? Math.max(4, (Math.abs(v) / max) * 100) : 0
          const good = hasIncome ? v >= 0 : true
          return (
            <button key={t.month} type="button" onClick={() => onPick(t.month)} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" aria-label={`${formatMonth(`${t.month}-01`)}: ${t.hasData ? `${hasIncome ? (v >= 0 ? 'saved' : 'short') : 'spent'} ${money(Math.round(Math.abs(v)))}` : 'no data'}`}>
              <span className={cx('tabular text-[11px] font-medium', !t.hasData ? 'text-slate-300' : good ? (hasIncome ? 'text-emerald-700' : 'text-slate-600') : 'text-rose-600')}>
                {t.hasData ? short(v) : '–'}
              </span>
              <span
                className={cx(
                  'w-full max-w-12 rounded-t-md transition-opacity group-hover:opacity-80',
                  !hasIncome ? 'bg-orange-400' : good ? 'bg-emerald-500' : 'bg-rose-500',
                  t.month === current ? 'ring-2 ring-navy-900 ring-offset-2 ring-offset-white' : 'opacity-80',
                )}
                style={{ height: `${h}%` }}
              />
              <span className={cx('text-xs', t.month === current ? 'font-semibold text-slate-900' : 'text-slate-500')}>{formatMonth(`${t.month}-01`).slice(0, 3)}</span>
            </button>
          )
        })}
      </div>
    </Card>
  )
}

/** ₹26.6k, −₹1.2k */
function short(n: number) {
  const a = Math.abs(n)
  const s = a >= 100000 ? `${(a / 100000).toFixed(a >= 1000000 ? 0 : 1)}L` : a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : String(Math.round(a))
  return `${n < 0 ? '−' : ''}₹${s}`
}

// ---------------------------------------------------------------- Plan & income

function PlanEditor({ onSaved, forMonth }: { onSaved: (month?: string) => void; forMonth?: string }) {
  const { data, today, savePlan } = useStore()
  const thisMonth = monthOf(today)
  // A past month (from its report's "Change plan" link), or this month.
  const past = !!forMonth && /^\d{4}-\d{2}$/.test(forMonth) && forMonth < thisMonth
  const month = past ? forMonth! : thisMonth
  const monthName = formatMonth(`${month}-01`)
  const nextPlan = data.monthPlans.filter((p) => p.id > month).sort((a, b) => a.id.localeCompare(b.id))[0]
  const byCategory = (m: string) => {
    const spends = spendsIn(data, m)
    return Object.fromEntries(planCategories.map((c) => [c.value, spends.filter((s) => s.category === c.value).reduce((t, s) => t + s.amount, 0)])) as Record<PlanCategory, number>
  }
  const last = useMemo(() => byCategory(addMonths(month, -1)), [data, month]) // eslint-disable-line react-hooks/exhaustive-deps
  const now = useMemo(() => byCategory(month), [data, month]) // eslint-disable-line react-hooks/exhaustive-deps
  const [values, setValues] = useState<Record<PlanCategory, number | ''>>(() => {
    const plan = Object.fromEntries(Object.entries(planLines(data, month)).map(([k, l]) => [k, l!.amount])) as Partial<Record<PlanCategory, number>>
    // No plan yet: start from the old UPI budgets, if any were set.
    if (!data.monthPlans.length)
      for (const b of data.budgets) {
        const c = b.category ? upiToPlan[b.category] : null
        if (c) plan[c] = (plan[c] ?? 0) + b.monthlyLimit
      }
    return Object.fromEntries(planCategories.map((c) => [c.value, plan[c.value] ?? ''])) as Record<PlanCategory, number | ''>
  })
  // How many months each amount covers: most are monthly; a bill every 2 months, fees every 6, insurance every year or two.
  const [every, setEvery] = useState<Partial<Record<PlanCategory, number>>>(() =>
    Object.fromEntries(Object.entries(planLines(data, month)).map(([k, l]) => [k, l!.every])),
  )
  const everyFor = (c: PlanCategory) => every[c] ?? 1
  const [saved, setSaved] = useState(false)
  const report = monthReport(data, month, today)
  const planned = planCategories.reduce((s, c) => {
    const v = values[c.value]
    return s + (v === '' ? 0 : monthlyShare({ amount: v, every: everyFor(c.value) }))
  }, 0)
  const unplanned = report.income - planned
  const plan = planFor(data, month)

  const save = () => {
    savePlan(
      Object.fromEntries(planCategories.map((c) => [c.value, { amount: values[c.value] === '' ? 0 : (values[c.value] as number), every: everyFor(c.value) }])),
      past ? month : undefined,
    )
    setSaved(true)
    setTimeout(() => onSaved(past ? month : undefined), 600)
  }
  const useLastMonth = () => {
    setSaved(false)
    setEvery({})
    setValues(Object.fromEntries(planCategories.map((c) => [c.value, last[c.value] ? Math.ceil(last[c.value] / 500) * 500 : ''])) as Record<PlanCategory, number | ''>)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card>
        <CardHeader
          title={past ? `Plan for ${monthName}` : `Plan from ${formatMonth(today)}`}
          subtitle="Type what you mean to spend on each. For something paid every few months (a bill every 2 months, fees, insurance), type what you pay each time and pick how often. Leave a box empty to just track it."
          icon={Target}
          action={
            Object.values(last).some(Boolean) ? (
              <Button size="sm" variant="secondary" onClick={useLastMonth}>
                Use last month
              </Button>
            ) : undefined
          }
        />
        <ul className="divide-y divide-slate-100">
          {planCategories.map((c) => (
            <li key={c.value} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-base" aria-hidden>
                {c.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
                  <span className={cx('size-2 rounded-full', c.color)} />
                  {c.label}
                </span>
                <span className="block text-xs text-slate-400">
                  {now[c.value] ? <span className="text-slate-600">{money(Math.round(now[c.value]))} spent {past ? `in ${monthName}` : 'this month'}</span> : `Nothing spent ${past ? `in ${monthName}` : 'this month'}`}
                  {last[c.value] ? ` · ${money(Math.round(last[c.value]))} ${past ? 'the month before' : 'last month'}` : ''}
                </span>
                {everyFor(c.value) > 1 && (
                  <Typical
                    category={c.value}
                    every={everyFor(c.value)}
                    onUse={(v) => (setSaved(false), setValues((s) => ({ ...s, [c.value]: v })))}
                  />
                )}
              </span>
              <div className="w-36 sm:w-44">
                <MoneyInput value={values[c.value]} onChange={(v) => (setSaved(false), setValues((s) => ({ ...s, [c.value]: v })))} placeholder="Not planned" aria-label={`${c.label} plan`} />
                <HowOften
                  label={c.label}
                  every={everyFor(c.value)}
                  onChange={(n) => (setSaved(false), setEvery((s) => ({ ...s, [c.value]: n })))}
                  hint={everyFor(c.value) > 1 && values[c.value] !== '' ? `≈ ${money(Math.round((values[c.value] as number) / everyFor(c.value)))} a month` : undefined}
                />
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 text-xs text-slate-500">
            {past ? (
              <p>
                {nextPlan ? `Only ${monthName} changes: ${formatMonth(`${nextPlan.id}-01`)} keeps its own plan.` : `Applies from ${monthName} until a later month has its own plan.`}{' '}
                <Link to="?tab=plan" className="font-medium text-brand-600 hover:text-brand-700">
                  Plan this month instead
                </Link>
              </p>
            ) : (
              <p>Applies from this month on. Past months keep the plan they had{plan ? `; last changed ${formatDate(plan.updatedAt.slice(0, 10))}` : ''}.</p>
            )}
            <p>
              {alertPercent(data.settings)
                ? `Devices get a morning alert once a category reaches ${alertPercent(data.settings)}% of its plan.`
                : 'Budget alerts on devices are off.'}{' '}
              <Link to="/settings" className="font-medium text-brand-600 hover:text-brand-700">
                Change
              </Link>
            </p>
          </div>
          <Button onClick={save}>{saved ? 'Saved ✓' : 'Save plan'}</Button>
        </div>
      </Card>

      <div className="space-y-6">
        {/* Salaries are today's; a past month keeps the ones it remembered. */}
        {!past && <Salaries />}
        <Card className="p-5">
          <p className="text-sm font-medium text-slate-500">{past ? monthName : 'This month'}</p>
          <dl className="mt-3 space-y-2 text-sm">
            <Row label="Household income" value={money(Math.round(report.income))} strong />
            <Row label="Planned spending" value={`− ${money(planned)}`} />
            <div className="border-t border-slate-100 pt-2">
              <Row label={unplanned >= 0 ? 'Left to save' : 'Planned past income'} value={money(Math.abs(Math.round(unplanned)))} strong tone={unplanned >= 0 ? 'text-emerald-600' : 'text-rose-600'} />
            </div>
          </dl>
          {report.income > 0 && (
            <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-slate-100">
              <div className={unplanned >= 0 ? 'bg-brand-500' : 'bg-rose-500'} style={{ width: `${Math.min(100, (planned / report.income) * 100)}%` }} />
              {unplanned > 0 && <div className="bg-emerald-400" style={{ width: `${(unplanned / report.income) * 100}%` }} />}
            </div>
          )}
          {report.income > 0 && unplanned >= 0 && <p className="mt-2 text-xs text-slate-500">{Math.round((unplanned / report.income) * 100)}% of income kept aside if the plan holds.</p>}
        </Card>
      </div>
    </div>
  )
}

/** "How often" under a plan amount: a month (most lines), every 2–6 months, a year, every 2–4 years. */
function HowOften({ label, every, onChange, hint }: { label: string; every: number; onChange: (every: number) => void; hint?: string }) {
  const choices = everyChoices.includes(every) ? everyChoices : [...everyChoices, every].sort((a, b) => a - b)
  return (
    <div className="mt-1 text-[11px]">
      <select
        value={every}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={`${label}: how often`}
        className={cx('rounded border-0 bg-transparent py-0.5 pl-0 pr-5 text-[11px] font-medium focus:ring-1 focus:ring-brand-500', every > 1 ? 'text-slate-900' : 'text-slate-500')}
      >
        {choices.map((n) => (
          <option key={n} value={n}>
            {everyLabel(n)}
          </option>
        ))}
      </select>
      {hint && <span className="block text-slate-500">{hint}</span>}
    </div>
  )
}

/** For a line every few months: what it has typically cost each time, with a button to plan that. */
function Typical({ category, every, onUse }: { category: PlanCategory; every: number; onUse: (amount: number) => void }) {
  const { data, today } = useStore()
  const typical = useMemo(() => typicalPeriodSpend(data, category, every, today), [data, category, every, today])
  if (!typical) return null
  const rounded = Math.round(typical / 10) * 10
  return (
    <span className="mt-0.5 block text-xs text-slate-500">
      Usually about {money(rounded)} {everyLabel(every)}{' '}
      <button type="button" onClick={() => onUse(rounded)} className="font-medium text-brand-600 hover:text-brand-700">
        Use it
      </button>
    </span>
  )
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-slate-600">{label}</dt>
      <dd className={cx('tabular', strong && 'font-semibold', tone ?? 'text-slate-900')}>{value}</dd>
    </div>
  )
}

/** Everyone's take-home. People edit their own; the admin can edit anyone's. */
function Salaries() {
  const { data, isAdmin } = useStore()
  const people = data.users.filter((u) => !data.household || data.household.members.some((m) => m.userId === u.id && m.status === 'active'))
  const total = people.reduce((s, u) => s + (u.salary ?? 0), 0)
  return (
    <Card>
      <CardHeader title="Salaries" subtitle={`${money(total)} a month together`} icon={Wallet} />
      <ul className="divide-y divide-slate-100">
        {people.map((u) => (
          <SalaryRow key={u.id} userId={u.id} canEdit={u.id === data.currentUserId || isAdmin} />
        ))}
      </ul>
      <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
        Rent, bonuses and interest go on the <Link to="/income" className="font-medium text-brand-600">Income</Link> page. Someone with no income of their own can still track what they spend.
      </p>
    </Card>
  )
}

function SalaryRow({ userId, canEdit }: { userId: Id; canEdit: boolean }) {
  const { data, setSalary } = useStore()
  const user = data.users.find((u) => u.id === userId)!
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState<number | ''>(user.salary ?? '')
  const label = user.salary === undefined ? 'Not set' : user.salary === 0 ? 'No income' : money(user.salary)
  return (
    <li className="px-5 py-3">
      <div className="flex items-center gap-3">
        <Avatar userId={userId} size="sm" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">
          {user.name}
          {userId === data.currentUserId && <span className="font-normal text-slate-400"> (you)</span>}
        </span>
        {!editing && <span className={cx('tabular text-sm', user.salary === undefined ? 'text-amber-700' : user.salary === 0 ? 'text-slate-400' : 'font-semibold text-slate-900')}>{label}</span>}
        {canEdit && !editing && (
          <button type="button" onClick={() => (setValue(user.salary ?? ''), setEditing(true))} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label={`Edit ${user.name}'s salary`}>
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
      {editing && (
        <div className="mt-2 space-y-2 pl-11">
          <MoneyInput autoFocus value={value} onChange={setValue} placeholder="Monthly take-home" aria-label={`${user.name}'s monthly salary`} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => (setSalary(userId, value === '' ? undefined : value), setEditing(false))}>
              Save
            </Button>
            <Button size="sm" variant="secondary" onClick={() => (setSalary(userId, 0), setEditing(false))}>
              No income
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}

// ---------------------------------------------------------------- Subcategories

function Subcategories() {
  const [open, setOpen] = useState<SubGroup | null>('groceries')
  // Spending categories, then money out that isn't spending (sorted all the same, never counted against the plan).
  const groups: { value: SubGroup; label: string; emoji: string }[] = [
    ...planCategories,
    ...(Object.entries(notSpendingGroups) as [SubGroup, (typeof notSpendingGroups)[keyof typeof notSpendingGroups]][]).map(([value, g]) => ({ value, label: `${g.label} (not spending)`, emoji: g.emoji })),
  ]
  return (
    <Card>
      <CardHeader title="Subcategories" subtitle="Ready-made ones for each category. Add your own, rename them, hide the ready-made ones you don’t use, or delete the ones you added." icon={PieChart} />
      <ul className="divide-y divide-slate-100">
        {groups.map((c) => (
          <li key={c.value}>
            <button type="button" onClick={() => setOpen(open === c.value ? null : c.value)} aria-expanded={open === c.value} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-slate-50/70">
              <span className="text-lg" aria-hidden>
                {c.emoji}
              </span>
              <span className="flex-1 text-sm font-medium text-slate-800">{c.label}</span>
              <SubCount category={c.value} />
              <ChevronDown className={cx('size-4 text-slate-400 transition-transform', open === c.value && 'rotate-180')} />
            </button>
            {open === c.value && <SubList category={c.value} />}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function SubCount({ category }: { category: SubGroup }) {
  const { data } = useStore()
  return <span className="text-xs text-slate-400">{subcategoriesOf(data, category).length}</span>
}

function SubList({ category }: { category: SubGroup }) {
  const { data, raw, isAdmin, saveSubcategory, deleteSubcategory } = useStore()
  const all = subcategoriesOf(data, category, true)
  const [confirm, dialog] = useConfirm()
  // Ready-made ones can only be hidden; one the household added can also be deleted, by whoever added it or the admin.
  const remove = (s: (typeof all)[number]) => {
    const used = raw.upiTransactions.filter((t) => t.subcategoryId === s.id).length
    confirm({
      title: `Delete “${s.name}”?`,
      message: used
        ? `${used} payment${used === 1 ? ' is' : 's are'} sorted under it. They stay in their category, just without a subcategory.`
        : 'No payments are sorted under it.',
      confirmLabel: 'Delete subcategory',
      onConfirm: () => deleteSubcategory(s.id),
    })
  }
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState('')
  if (category === 'subscriptions')
    return <p className="px-5 pb-4 pl-14 text-sm text-slate-500">These follow each subscription’s type on the Subscriptions page.</p>
  return (
    <div className="space-y-1 px-5 pb-4 pl-14">
      {dialog}
      {all.map((s) => (
        <div key={s.id} className="flex items-center gap-2 text-sm">
          {renaming === s.id ? (
            <form
              className="flex flex-1 items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (name.trim()) saveSubcategory({ id: s.id, category, name, hidden: s.hidden })
                setRenaming(null)
              }}
            >
              <Input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Subcategory name" className="py-1" />
              <Button size="sm" type="submit">
                Save
              </Button>
            </form>
          ) : (
            <>
              <span className={cx('flex-1', s.hidden ? 'text-slate-400 line-through' : 'text-slate-700')}>{s.name}</span>
              {!s.builtIn && <span className="rounded bg-brand-50 px-1.5 text-[11px] font-medium text-brand-700">Yours</span>}
              <button type="button" onClick={() => (setRenaming(s.id), setName(s.name))} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label={`Rename ${s.name}`}>
                <Pencil className="size-3.5" />
              </button>
              <button type="button" onClick={() => saveSubcategory({ id: s.id, category, name: s.name, hidden: !s.hidden })} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label={s.hidden ? `Show ${s.name}` : `Hide ${s.name}`} title={s.hidden ? 'Show' : 'Hide'}>
                {s.hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
              </button>
              {!s.builtIn && canManage(raw.subcategories.find((x) => x.id === s.id)?.createdByUserId, raw.currentUserId, isAdmin) && (
                <button type="button" onClick={() => remove(s)} className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Delete ${s.name}`} title="Delete">
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      ))}
      <div className="pt-2">
        <SubcategoryChips category={category} value="" onChange={() => undefined} addOnly />
      </div>
    </div>
  )
}
