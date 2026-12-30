import { ArrowRight, CalendarClock, PieChart, Plus, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MessageBanner } from './BudgetTone'
import { AddSpendModal } from './SpendForm'
import { formatDate, formatMonth } from '../lib/dates'
import { toneStyle } from '../lib/toneStyle'
import { money } from '../lib/format'
import { alertPercent, headline, monthOf, monthReport, planCategory, planFor, startedPartway, type Tone } from '../lib/plan'
import { salaryDaySummary } from '../lib/salaryDay'
import { useCurrentUser, useStore } from '../store/AppStore'
import { roleOf } from '../store/profiles'
import { Button, Card, CardHeader, MoneyInput, cx } from './ui'

/**
 * Setting up the month: first each person's own take-home (or "no income"), then the household's plan.
 * Shown on the dashboard until both are done; a new person who joins sees the salary step for themselves.
 */
export function MonthSetupCard() {
  const { data, today, setSalary } = useStore()
  const me = useCurrentUser()
  const [value, setValue] = useState<number | ''>('')
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(`life-maintenance:month-setup-later:${me.id}`) === '1')
  if (hidden) return null
  const later = () => {
    sessionStorage.setItem(`life-maintenance:month-setup-later:${me.id}`, '1')
    setHidden(true)
  }

  if (me.salary === undefined) {
    return (
      <Card className="mb-6 overflow-hidden">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end">
          <div className="flex flex-1 gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Wallet className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900">What’s your monthly take-home salary?</p>
              <p className="mt-0.5 text-sm text-slate-500">Every spend is taken off it, so at the end of the month you see what you saved. Everyone in the household adds their own.</p>
              <div className="mt-3 max-w-xs">
                <MoneyInput value={value} onChange={setValue} placeholder="e.g. 60000" aria-label="Your monthly take-home salary" />
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 sm:justify-end">
            <Button disabled={value === '' || value <= 0} onClick={() => value !== '' && setSalary(me.id, value)}>
              Save salary
            </Button>
            <Button variant="secondary" onClick={() => setSalary(me.id, 0)}>
              I don’t have an income
            </Button>
            <Button variant="ghost" onClick={later}>
              Later
            </Button>
          </div>
        </div>
      </Card>
    )
  }

  // The household's plan is the admin's to set up; others see it on the budget page once it's there.
  if (roleOf(me, data) === 'admin' && !planFor(data, monthOf(today))?.amounts.length && !data.monthPlans.some((p) => p.amounts.length)) {
    return (
      <Card className="mb-6 flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <PieChart className="size-5" />
        </span>
        <div className="flex-1">
          <p className="font-semibold text-slate-900">Plan your month</p>
          <p className="text-sm text-slate-500">Type what you mean to spend on groceries, food, fuel and the rest. Each month you’ll see what was saved or overspent in each.</p>
        </div>
        <div className="flex gap-2">
          <Link to="/budget?tab=plan" className="inline-flex items-center justify-center rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">
            Plan your month
          </Link>
          <Button variant="ghost" onClick={later}>
            Later
          </Button>
        </div>
      </Card>
    )
  }
  return null
}

/**
 * The household started partway through this month: the salary counts in full but only spends since then do,
 * so "Left this month" reads high. Says so once, and offers to add what already went out.
 */
export function FirstMonthNote({ className }: { className?: string }) {
  const { data, today } = useStore()
  const me = useCurrentUser()
  const on = startedPartway(data, today)
  const key = `life-maintenance:first-month-note:${me.id}:${monthOf(today)}`
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === '1')
  const [adding, setAdding] = useState(false)
  if (!on || hidden) return null
  const month = formatMonth(`${monthOf(today)}-01`).split(' ')[0]
  const gotIt = () => {
    localStorage.setItem(key, '1')
    setHidden(true)
  }
  return (
    <section aria-label="Your first month" className={className}>
      <Card className="flex flex-col gap-3 border-l-4 border-l-sky-400 p-5 sm:flex-row sm:items-center">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
          <CalendarClock className="size-5" />
        </span>
        <div className="flex-1">
          <p className="font-semibold text-slate-900">Your first month started on {formatDate(on)}</p>
          <p className="text-sm text-slate-500">
            {month}’s salary counts in full, but only what you added since {formatDate(on)} counts as spent. Already paid rent, fees or other big things this month? Add them so “Left this
            month” is right.
          </p>
        </div>
        <div className="flex gap-2">
          <Button icon={Plus} onClick={() => setAdding(true)}>
            Add earlier spend
          </Button>
          <Button variant="ghost" onClick={gotIt}>
            Got it
          </Button>
        </div>
        {adding && <AddSpendModal onClose={() => setAdding(false)} />}
      </Card>
    </section>
  )
}

/** Payday: the salary, and what's still to pay before the next one, so the person sees what's free to spend. */
export function SalaryDayCard({ className }: { className?: string }) {
  const { data, today } = useStore()
  const me = useCurrentUser()
  const summary = salaryDaySummary(data, me.id, today)
  const key = summary ? `life-maintenance:salary-day:${me.id}:${summary.paidOn}` : ''
  const [hidden, setHidden] = useState(() => !!key && localStorage.getItem(key) === '1')
  if (!summary || hidden || (key && localStorage.getItem(key) === '1')) return null
  const line = (label: string, x: { count: number; total: number }) =>
    x.count ? (
      <li className="flex justify-between gap-3">
        <span>
          {label} <span className="text-slate-400">({x.count})</span>
        </span>
        <span className="tabular">− {money(Math.round(x.total))}</span>
      </li>
    ) : null
  const close = () => {
    localStorage.setItem(key, '1')
    setHidden(true)
  }
  return (
    <section aria-label="Salary day" className={className}>
      <Card className="border-l-4 border-l-emerald-400 p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Wallet className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-slate-900">
              {summary.paidOn === today ? 'Salary day' : `Salary came in on ${formatDate(summary.paidOn)}`}: {money(summary.salary)}
            </p>
            <p className="text-sm text-slate-500">What you’re down to pay before the next one on {formatDate(summary.next)}:</p>
            <ul className="mt-2 space-y-1 text-sm text-slate-700">
              {line('Bills', summary.bills)}
              {line('Subscriptions', summary.subscriptions)}
              {line('Savings & SIPs', summary.savings)}
              {!summary.bills.count && !summary.subscriptions.count && !summary.savings.count && <li className="text-slate-500">Nothing: no bills, renewals or savings are on you.</li>}
              <li className="flex justify-between gap-3 border-t border-slate-100 pt-1.5 font-semibold text-slate-900">
                <span>{summary.left >= 0 ? 'Free for everyday spending' : 'Short before the next salary'}</span>
                <span className={cx('tabular', summary.left < 0 && 'text-rose-600')}>{money(Math.abs(Math.round(summary.left)))}</span>
              </li>
            </ul>
          </div>
          <Button variant="ghost" size="sm" onClick={close}>
            Got it
          </Button>
        </div>
      </Card>
    </section>
  )
}

/** The month so far, on the dashboard: one line, the total and the categories to watch. */
export function MonthBudgetCard({ onlyUserId }: { onlyUserId?: string }) {
  const { data, today } = useStore()
  const r = monthReport(data, monthOf(today), today, onlyUserId)
  if (!r.income && !r.spent) return null
  const watch = r.categories
    .filter((c) => c.planned && !c.period)
    .map((c) => ({ c, ratio: c.spent / c.planned! }))
    .sort((a, b) => b.ratio - a.ratio)
    .slice(0, 4)
  const used = r.income ? Math.min(100, (r.spent / r.income) * 100) : 0
  const close = (alertPercent(data.settings) || 80) / 100
  return (
    <Card>
      <CardHeader
        title="Monthly budget"
        subtitle={onlyUserId ? 'Yours, this month' : 'Household, this month'}
        icon={PieChart}
        action={
          <Link to="/budget" className="text-sm font-medium text-brand-600 hover:text-brand-700">
            Report
          </Link>
        }
      />
      <div className="space-y-4 px-5 py-4">
        {r.income > 0 && (
          <div>
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-slate-600">Spent {money(Math.round(r.spent))}</span>
              <span className={cx('tabular font-semibold', r.left >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                {r.left >= 0 ? `${money(Math.round(r.left))} left` : `${money(Math.round(-r.left))} short`}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-emerald-100">
              <div className={cx('h-full rounded-full', r.saved >= 0 ? 'bg-brand-500' : 'bg-rose-500')} style={{ width: `${used}%` }} />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              of {money(Math.round(r.income))} income{r.due > 0 ? `, after ${money(Math.round(r.due))} still due` : ''}
            </p>
          </div>
        )}
        {watch.length > 0 && (
          <ul className="space-y-2.5">
            {watch.map(({ c, ratio }) => {
              const tone: Tone = ratio > 1 ? 'over' : ratio >= close ? 'warn' : 'on-track'
              const info = planCategory[c.category]
              return (
                <li key={c.category}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2 text-slate-700">
                      <span aria-hidden>{info.emoji}</span>
                      <span className="truncate">{info.label}</span>
                    </span>
                    <span className="tabular shrink-0 text-xs text-slate-500">
                      <span className={cx('font-medium', tone === 'over' ? 'text-rose-600' : 'text-slate-900')}>{money(Math.round(c.spent))}</span> / {money(c.planned!)}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={cx('h-full rounded-full', toneStyle[tone].bar)} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        <MessageBanner message={headline(r, money, r.income > 0)} className="text-xs" />
        <Link to="/budget" className="flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          See every category <ArrowRight className="size-3.5" />
        </Link>
      </div>
    </Card>
  )
}
