import { canManage } from '../lib/ownership'
import { ExportMenu } from '../components/ExportMenu'
import { exportSavingsGoals, exportSavingsTransactions } from '../lib/export'
import { ArrowDownLeft, ArrowUpRight, CalendarRange, CheckCircle2, IndianRupee, LineChart, Pause, Pencil, PiggyBank, Play, Plus, RotateCcw, Square, Target, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ContributionModal } from '../components/forms'
import { RowMenu } from '../components/RowMenu'
import { GoalFormModal, SipAmountModal } from '../components/savingsForms'
import { Badge, Button, Card, CardHeader, EmptyState, Field, Modal, MoneyInput, PageHeader, Person, ProgressBar, StatCard, cx, useConfirm, PrivateMark } from '../components/ui'
import { addDays, formatDate, formatDateLong, formatMonth, relativeDay, sameMonth } from '../lib/dates'
import { money, savingsKindLabel } from '../lib/format'
import { goalProgress, isSip, sipSummary } from '../lib/selectors'
import { amountOn, frequencyOf, isInstalment, isOpening, monthlyEquivalent as goalMonthly, nextAmountChange, nextInstalment, scheduleText, spreadMonthly, stepUpText } from '../lib/sip'
import { useStore } from '../store/AppStore'
import type { SavingsGoal, SavingsGoalKind, SavingsTransaction } from '../types'

const signed = (n: number) => `${n >= 0 ? '+' : '−'}${money(Math.abs(Math.round(n)))}`

export function Savings() {
  const { data, today, setGoalStatus, deleteSavingsGoal } = useStore()
  const [confirm, confirmDialog] = useConfirm()
  const [params, setParams] = useSearchParams()
  const [contributing, setContributing] = useState<SavingsGoal | null>(null)
  const [editing, setEditing] = useState<{ goal?: SavingsGoal; kind?: SavingsGoalKind } | null>(null)
  const [valuing, setValuing] = useState<SavingsGoal | null>(null)

  const byStatus = (a: SavingsGoal, b: SavingsGoal) => (a.status === 'completed' ? 1 : 0) - (b.status === 'completed' ? 1 : 0)
  const goals = data.savingsGoals.filter((g) => !isSip(g)).sort(byStatus)
  const sips = data.savingsGoals.filter(isSip).sort(byStatus)
  const all = [...sips, ...goals]
  const selected = all.find((g) => g.id === params.get('g')) ?? all[0]

  const activeAll = all.filter((g) => g.status === 'active')
  const openGoals = goals.filter((g) => g.status !== 'completed')
  const totalSaved = openGoals.reduce((s, g) => s + goalProgress(g, data.savingsTransactions, today).saved, 0)
  const totalTarget = openGoals.reduce((s, g) => s + g.targetAmount, 0)
  const sipTotals = sips.reduce(
    (acc, g) => {
      const x = sipSummary(g, data.savingsTransactions)
      // Gains only count for SIPs whose current value someone has entered.
      return { invested: acc.invested + x.invested, value: acc.value + x.value, gain: acc.gain + (x.hasValue ? x.gain : 0), valued: acc.valued + (x.hasValue ? 1 : 0) }
    },
    { invested: 0, value: 0, gain: 0, valued: 0 },
  )
  const planned = Math.round(activeAll.reduce((s, g) => s + goalMonthly(g, today), 0))
  // A starting balance was saved before the goal was added, so it isn't this month's saving.
  const thisMonth = data.savingsTransactions.filter((t) => t.type === 'contribution' && !isOpening(t) && sameMonth(t.date, today)).reduce((s, t) => s + t.amount, 0)

  const confirmDelete = (g: SavingsGoal) => {
    const saved = goalProgress(g, data.savingsTransactions, today).saved
    const entries = data.savingsTransactions.filter((t) => t.goalId === g.id).length
    confirm({
      title: `Delete ${g.name}?`,
      confirmLabel: isSip(g) ? 'Delete SIP' : 'Delete goal',
      onConfirm: () => {
        deleteSavingsGoal(g.id)
        setParams({})
      },
      message: (
        <div className="space-y-2">
          <p>
            This removes the {isSip(g) ? 'SIP' : 'goal'} and its {entries} {entries === 1 ? 'entry' : 'entries'}. This can't be undone.
          </p>
          <p className="rounded-lg bg-slate-50 px-3 py-2">
            Your actual money isn't affected — the {money(saved)} {isSip(g) ? 'invested' : 'you’ve set aside'} stays wherever it is.{isSip(g) ? ' Remember to stop the SIP with your fund house if you mean to.' : ''} Only this record is deleted.
          </p>
          <p>It will disappear for every profile on this login.</p>
        </div>
      ),
    })
  }

  const actions = (
    <>
      {data.savingsGoals.length > 0 && (
        <ExportMenu
          options={[
            { label: 'Goals & SIPs', hint: `${data.savingsGoals.length}`, whole: true, run: () => exportSavingsGoals(data, today) },
            { label: 'Contributions', hint: `${data.savingsTransactions.length}`, run: () => exportSavingsTransactions(data, today) },
          ]}
        />
      )}
      <Button variant="secondary" icon={LineChart} onClick={() => setEditing({ kind: 'sip' })}>
        Add SIP
      </Button>
      <Button icon={Plus} onClick={() => setEditing({})}>
        New goal
      </Button>
    </>
  )

  return (
    <>
      <PageHeader
        title="Savings Commitments"
        description="Goals and SIPs in one place. This is a tracker only — it doesn't hold, move or invest money."
        actions={actions}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Saved towards goals" value={money(totalSaved)} hint={`of ${money(totalTarget)} across ${openGoals.length} goal${openGoals.length === 1 ? '' : 's'}`} icon={PiggyBank} tone="success" />
        <StatCard
          label={sipTotals.valued ? 'SIP value' : 'Invested in SIPs'}
          value={money(Math.round(sipTotals.valued ? sipTotals.value : sipTotals.invested))}
          hint={
            !sips.length
              ? 'No SIPs added'
              : sipTotals.valued
                ? `${money(sipTotals.invested)} invested · ${signed(sipTotals.gain)}${sipTotals.valued < sips.length ? ` on ${sipTotals.valued} of ${sips.length}` : ''}`
                : `${sips.length} SIP${sips.length === 1 ? '' : 's'} · add current values to see gains`
          }
          icon={LineChart}
          tone="brand"
        />
        <StatCard label="Planned per month" value={money(planned)} hint={`${activeAll.length} active · goals & SIPs`} icon={Target} />
        <StatCard label="Put aside this month" value={money(thisMonth)} hint={planned ? `${Math.round((thisMonth / planned) * 100)}% of the ${money(planned)} planned` : 'Nothing planned each month'} tone={thisMonth >= planned ? 'success' : 'default'} />
      </div>

      {all.length === 0 ? (
        <Card className="mt-6">
          <EmptyState icon={PiggyBank} title="No goals or SIPs yet">
            Set a target — an emergency fund, a trip, a down payment — or add the SIPs you already run, and track what goes in each month.
            <div className="mt-4 flex justify-center gap-2">{actions}</div>
          </EmptyState>
        </Card>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-5">
          <div className="space-y-6 lg:col-span-2">
            {sips.length > 0 && (
              <section>
                <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">SIPs</h2>
                <div className="space-y-3">
                  {sips.map((g) => (
                    <SipCard key={g.id} goal={g} selected={g.id === selected?.id} onSelect={() => setParams({ g: g.id })} />
                  ))}
                </div>
              </section>
            )}
            {goals.length > 0 && (
              <section>
                <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Goals</h2>
                <div className="space-y-3">
                  {goals.map((g) => (
                    <GoalCard key={g.id} goal={g} selected={g.id === selected?.id} onSelect={() => setParams({ g: g.id })} />
                  ))}
                </div>
              </section>
            )}
          </div>

          {selected && (
            <GoalDetail
              goal={selected}
              onContribute={() => setContributing(selected)}
              onEdit={() => setEditing({ goal: selected })}
              onValue={() => setValuing(selected)}
              onStatus={(s) => setGoalStatus(selected.id, s)}
              onDelete={() => confirmDelete(selected)}
            />
          )}
        </div>
      )}

      <ContributionModal goal={contributing} onClose={() => setContributing(null)} />
      {editing && <GoalFormModal goal={editing.goal} defaultKind={editing.kind} onClose={() => setEditing(null)} onSaved={(id) => setParams({ g: id })} />}
      {valuing && <SipValueModal goal={valuing} onClose={() => setValuing(null)} />}
      {confirmDialog}
    </>
  )
}

// ---------------------------------------------------------------- List cards

function cardClass(selected: boolean, done: boolean) {
  return cx(
    'block w-full rounded-xl border p-4 text-left transition-colors',
    selected ? 'border-brand-300 bg-white ring-1 ring-brand-300' : 'border-slate-200 bg-white hover:border-slate-300',
    done && 'opacity-75',
  )
}

function GoalCard({ goal: g, selected, onSelect }: { goal: SavingsGoal; selected: boolean; onSelect: () => void }) {
  const { data, today } = useStore()
  const p = goalProgress(g, data.savingsTransactions, today)
  return (
    <button type="button" onClick={onSelect} className={cardClass(selected, g.status === 'completed')}>
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium text-slate-900">
          {g.name}
          {g.isPrivate && <PrivateMark />}
        </span>
        {g.status === 'completed' ? (
          <Badge tone="emerald">Completed</Badge>
        ) : g.status === 'paused' ? (
          <Badge tone="amber">Paused</Badge>
        ) : p.onTrack === false ? (
          <Badge tone="amber">Behind plan</Badge>
        ) : (
          <Badge tone="emerald">On track</Badge>
        )}
      </div>
      <div className="mt-3">
        <ProgressBar value={p.percent} tone={g.status === 'completed' ? 'success' : p.onTrack === false ? 'warning' : 'brand'} />
      </div>
      <div className="tabular mt-2 flex justify-between text-xs text-slate-500">
        <span>
          <span className="font-semibold text-slate-800">{money(p.saved)}</span> of {money(g.targetAmount)}
        </span>
        <span>{p.percent.toFixed(1)}%</span>
      </div>
    </button>
  )
}

function SipCard({ goal: g, selected, onSelect }: { goal: SavingsGoal; selected: boolean; onSelect: () => void }) {
  const { data, today } = useStore()
  const x = sipSummary(g, data.savingsTransactions)
  const p = goalProgress(g, data.savingsTransactions, today)
  return (
    <button type="button" onClick={onSelect} className={cardClass(selected, g.status === 'completed')}>
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium text-slate-900">
          {g.name}
          {g.isPrivate && <PrivateMark />}
        </span>
        <span className="flex shrink-0 gap-1">
          {g.status === 'completed' ? <Badge>Stopped</Badge> : g.status === 'paused' ? <Badge tone="amber">Paused</Badge> : g.autoDebit && <Badge tone="blue">Auto-debit</Badge>}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {scheduleText(g, money(amountOn(g, today)))} · {x.instalments} instalment{x.instalments === 1 ? '' : 's'}
      </p>
      {g.targetAmount > 0 && (
        <div className="mt-3">
          <ProgressBar value={p.percent} />
        </div>
      )}
      <div className="tabular mt-2 flex justify-between text-xs text-slate-500">
        <span>
          <span className="font-semibold text-slate-800">{money(Math.round(x.value))}</span> {x.hasValue ? 'value' : 'invested'}
          {g.targetAmount > 0 && ` · target ${money(g.targetAmount)}`}
        </span>
        {x.hasValue && <span className={x.gain >= 0 ? 'text-emerald-700' : 'text-rose-600'}>{`${x.gain >= 0 ? '+' : ''}${x.gainPercent.toFixed(1)}%`}</span>}
      </div>
    </button>
  )
}

// ---------------------------------------------------------------- Detail

function GoalDetail({
  goal,
  onContribute,
  onEdit,
  onValue,
  onStatus,
  onDelete,
}: {
  goal: SavingsGoal
  onContribute: () => void
  onEdit: () => void
  onValue: () => void
  onStatus: (s: SavingsGoal['status']) => void
  onDelete: () => void
}) {
  const { data, today, deleteSavingsTransaction, isAdmin } = useStore()
  const [confirm, confirmDialog] = useConfirm()
  const [spreading, setSpreading] = useState<SavingsTransaction | null>(null)
  const [changingAmount, setChangingAmount] = useState(false)
  const sip = isSip(goal)
  const removeEntry = (t: SavingsTransaction) =>
    confirm({
      title: 'Remove this entry?',
      confirmLabel: 'Remove entry',
      onConfirm: () => deleteSavingsTransaction(t.id),
      message: (
        <p>
          {money(t.amount)} on {formatDateLong(t.date)} comes off the {sip ? 'invested' : 'saved'} total.
          {t.source === 'auto' ? ' Use this if the debit didn’t go through — it won’t be recorded again.' : ''}
        </p>
      ),
    })
  const p = goalProgress(goal, data.savingsTransactions, today)
  const x = sipSummary(goal, data.savingsTransactions)
  const txs = data.savingsTransactions.filter((t) => t.goalId === goal.id).sort((a, b) => b.date.localeCompare(a.date))
  const canDelete = canManage(goal.ownerUserId, data.currentUserId, isAdmin)
  const nextDate = nextInstalment(goal, data.savingsTransactions, today)
  const perMonth = frequencyOf(goal) !== 'monthly' ? ` · about ${money(Math.round(goalMonthly(goal, today)))} a month` : ''
  const now = amountOn(goal, today)
  const change = goal.status === 'active' ? nextAmountChange(goal, today) : undefined

  const subtitle = sip
    ? [`SIP · ${scheduleText(goal, money(now))}${perMonth}`, goal.stepUp && goal.stepUp.value > 0 && stepUpText(goal.stepUp, money), goal.autoDebit && 'auto-debit', goal.folio && `folio ${goal.folio}`].filter(Boolean).join(' · ')
    : `${savingsKindLabel[goal.kind]} · ${goal.targetDate ? `target ${formatMonth(goal.targetDate)}` : 'no target date'}`

  const stats: [string, string, string?][] = sip
    ? x.hasValue
      ? [
          ['Invested', money(x.invested)],
          ['Current value', money(Math.round(x.value))],
          ['Gain / loss', `${signed(x.gain)} (${x.gainPercent.toFixed(1)}%)`, x.gain >= 0 ? 'text-emerald-700' : 'text-rose-600'],
          ['Instalments', String(x.instalments)],
        ]
      : // No value entered yet: show what's known instead of empty gain figures.
        [
          ['Invested', money(x.invested)],
          ['Instalments', String(x.instalments)],
          ['Next instalment', goal.status === 'active' ? formatDate(nextDate) : '—'],
          ['Per month', money(Math.round(goalMonthly(goal, today)))],
        ]
    : [
        ['Saved', money(p.saved)],
        ['Remaining', money(p.remaining)],
        ['Planned', `${money(now)}/mo`],
        ['Needed', p.requiredMonthly ? `${money(Math.ceil(p.requiredMonthly))}/mo` : '—'],
      ]

  let summary: string
  if (sip) {
    summary =
      goal.status === 'completed'
        ? 'This SIP is stopped. Past instalments stay in the history.'
        : goal.status === 'paused'
          ? 'Paused — no instalment reminders until you resume.'
          : `Next instalment ${formatDate(nextDate)} (${relativeDay(nextDate, today)}).${goal.autoDebit ? ' It’s auto-debited and recorded automatically — keep the amount in your account.' : ''}`
    if (change) summary += ` From ${formatDate(change.from)} each instalment is ${money(change.amount)}.`
    if (goal.targetAmount > 0 && goal.status !== 'completed') summary += ` ${Math.round(p.percent)}% of the ${money(goal.targetAmount)} target invested.`
  } else {
    summary =
      goal.status === 'completed'
        ? 'Goal reached — well done.'
        : p.monthsLeft !== undefined && p.requiredMonthly !== undefined
          ? p.onTrack
            ? `At ${money(now)} a month you'll reach ${money(goal.targetAmount)} by ${formatMonth(goal.targetDate!)} (${p.monthsLeft} saving${p.monthsLeft === 1 ? '' : 's'} left).`
            : `To reach ${money(goal.targetAmount)} by ${formatMonth(goal.targetDate!)} you'd need about ${money(Math.ceil(p.requiredMonthly))} a month for the ${p.monthsLeft} saving${p.monthsLeft === 1 ? '' : 's'} left — ${money(Math.ceil(p.requiredMonthly - now))} more than planned.`
          : `Planned contribution ${goal.contributionDay >= 31 ? 'on the last day' : `on day ${goal.contributionDay}`} of each month${goal.contributionDay > 28 && goal.contributionDay < 31 ? ' (or its last day)' : ''}.`
  }

  return (
    <Card className="self-start lg:col-span-3">
      <CardHeader
        title={goal.name}
        subtitle={subtitle}
        action={
          <div className="flex items-center gap-1.5">
            {goal.status !== 'completed' && (
              <Button size="sm" icon={Plus} onClick={onContribute}>
                {sip ? 'Add instalment' : 'Add entry'}
              </Button>
            )}
            <RowMenu
              label={`More actions for ${goal.name}`}
              items={[
                { label: sip ? 'Edit SIP' : 'Edit goal', icon: Pencil, onClick: onEdit },
                sip && goal.status !== 'completed' && { label: 'Change amount', icon: IndianRupee, onClick: () => setChangingAmount(true) },
                sip && { label: 'Update current value', icon: LineChart, onClick: onValue },
                goal.status === 'active' && { label: 'Pause', icon: Pause, onClick: () => onStatus('paused') },
                goal.status === 'paused' && { label: 'Resume', icon: Play, onClick: () => onStatus('active') },
                goal.status !== 'completed' && (sip ? { label: 'Stop SIP', icon: Square, onClick: () => onStatus('completed') } : { label: 'Mark completed', icon: CheckCircle2, onClick: () => onStatus('completed') }),
                goal.status === 'completed' && { label: sip ? 'Restart SIP' : 'Reopen goal', icon: RotateCcw, onClick: () => onStatus('active') },
                goal.status === 'completed' && { label: sip ? 'Record redemption' : 'Record withdrawal', icon: ArrowUpRight, onClick: onContribute },
                {
                  label: sip ? 'Delete SIP' : 'Delete goal',
                  icon: Trash2,
                  danger: true,
                  separated: true,
                  disabled: !canDelete,
                  title: canDelete ? undefined : 'Only the owner or the admin can delete this',
                  onClick: onDelete,
                },
              ]}
            />
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-px bg-slate-100 sm:grid-cols-4">
        {stats.map(([k, v, tone]) => (
          <div key={k} className="bg-white px-5 py-3">
            <p className="text-xs text-slate-500">{k}</p>
            <p className={cx('tabular mt-0.5 font-semibold', tone ?? 'text-slate-900')}>{v}</p>
          </div>
        ))}
      </div>
      <div className="border-y border-slate-100 px-5 py-3 text-sm text-slate-600">
        {summary}
        {sip && (
          <span className="mt-1 block text-xs text-slate-500">
            {x.hasValue && goal.valueUpdatedOn ? `Value as of ${formatDateLong(goal.valueUpdatedOn)}. ` : 'Add the current value from your fund statement to see gains. '}
            <button type="button" onClick={onValue} className="font-medium text-brand-600 hover:text-brand-700">
              Update value
            </button>
          </span>
        )}
        <span className="mt-1 flex items-center gap-2 text-xs text-slate-500">
          Responsible: <Person userId={goal.responsibleUserId} />
        </span>
      </div>
      {txs.length ? (
        <ul className="divide-y divide-slate-100">
          {txs.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-5 py-3 text-sm">
              <span className={cx('flex size-8 items-center justify-center rounded-lg', t.type === 'contribution' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600')}>
                {t.type === 'contribution' ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-slate-800">
                  {isOpening(t) ? 'Starting balance' : t.source === 'top-up' ? 'Top-up' : t.type === 'contribution' ? (sip ? 'Instalment' : 'Contribution') : sip ? 'Redemption' : 'Withdrawal'}
                  {t.source === 'auto' && <span className="ml-1.5 text-xs text-slate-500">· auto-debit</span>}
                  {t.upiTransactionId && <span className="ml-1.5 text-xs text-emerald-700">· paid by UPI</span>}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {formatDateLong(t.date)}
                  {t.note && ` · ${t.note}`}
                </p>
              </div>
              <Person userId={t.byUserId} />
              <span className={cx('tabular w-24 text-right font-semibold', t.type === 'contribution' ? 'text-emerald-700' : 'text-rose-600')}>
                {t.type === 'contribution' ? '+' : '−'}
                {money(t.amount)}
              </span>
              <RowMenu
                label={`Actions for the entry on ${formatDateLong(t.date)}`}
                items={[
                  ...(isOpening(t) && frequencyOf(goal) === 'monthly' ? [{ label: 'Spread over past months…', icon: CalendarRange, onClick: () => setSpreading(t) }] : []),
                  { label: 'Remove entry', icon: Trash2, danger: true, onClick: () => removeEntry(t) },
                ]}
              />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={PiggyBank} title="No entries yet" />
      )}
      {changingAmount && <SipAmountModal goal={goal} onClose={() => setChangingAmount(false)} />}
      {spreading && <SpreadOpeningModal goal={goal} entry={spreading} onClose={() => setSpreading(null)} />}
      {confirmDialog}
    </Card>
  )
}

/**
 * A starting balance that was really saved month by month: record it as a saving in each of those
 * months, so each past month's plan shows what was set aside then instead of it all landing today.
 */
function SpreadOpeningModal({ goal, entry, onClose }: { goal: SavingsGoal; entry: SavingsTransaction; onClose: () => void }) {
  const { data, today, spreadOpening } = useStore()
  const [each, setEach] = useState<number | ''>(goal.plannedMonthly > 0 ? Math.min(goal.plannedMonthly, entry.amount) : '')
  const [error, setError] = useState('')
  // End before the goal's first recorded instalment, so the spread never doubles up a month.
  const firstInstalment = data.savingsTransactions.filter((t) => isInstalment(t, goal)).reduce<string | undefined>((m, t) => (!m || t.date < m ? t.date : m), undefined)
  const until = firstInstalment && firstInstalment <= today ? addDays(firstInstalment, -1) : today
  const parts = each === '' ? [] : spreadMonthly(entry.amount, each, goal.contributionDay, until)
  const tooMany = parts.length > 120
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (each === '' || each <= 0) return setError('Enter how much you saved each month.')
    if (tooMany) return setError('That’s more than 10 years of months. Enter a larger monthly amount.')
    spreadOpening(entry.id, parts)
    onClose()
  }
  const n = parts.length
  return (
    <Modal open onClose={onClose} title="Spread over past months" description={`Record the ${money(entry.amount)} starting balance as savings in the months you put it aside.`}>
      <form onSubmit={save} className="space-y-4" noValidate>
        <Field label="Saved each month" hint={`On ${goal.contributionDay >= 31 ? 'the last day' : `day ${goal.contributionDay}`} of each month${goal.contributionDay > 28 && goal.contributionDay < 31 ? ' (or its last day)' : ''}. If it doesn’t divide evenly, the first month gets the rest.`}>
          <MoneyInput value={each} onChange={(v) => (setEach(v), setError(''))} autoFocus />
        </Field>
        {n > 0 && !tooMany && (
          <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-700" data-testid="spread-preview">
            <p className="font-medium">
              {n} month{n === 1 ? '' : 's'}: {formatMonth(parts[0].date)}
              {n > 1 && ` to ${formatMonth(parts[n - 1].date)}`}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {parts[0].amount !== parts[n - 1].amount ? `${money(parts[0].amount)} in ${formatMonth(parts[0].date)}, then ${money(parts[n - 1].amount)} a month.` : `${money(parts[0].amount)} each month.`} The goal’s start moves back to {formatDateLong(parts[0].date)}.
            </p>
          </div>
        )}
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Spread it</Button>
        </div>
      </form>
    </Modal>
  )
}

/** Record a SIP's current market value, e.g. from a CAS or fund-house statement. */
function SipValueModal({ goal, onClose }: { goal: SavingsGoal; onClose: () => void }) {
  const { data, updateSipValue } = useStore()
  const x = sipSummary(goal, data.savingsTransactions)
  const [value, setValue] = useState<number | ''>(goal.currentValue ?? '')
  const [error, setError] = useState('')
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (value === '' || value < 0) return setError('Enter the current value.')
    updateSipValue(goal.id, value)
    onClose()
  }
  const gain = value === '' ? undefined : value - x.invested
  return (
    <Modal open onClose={onClose} title={`Current value · ${goal.name}`} description="Copy it from your fund house app or statement. Gains are worked out against what you’ve invested.">
      <form onSubmit={save} className="space-y-4" noValidate>
        <Field label="Current value" hint={gain === undefined ? `Invested so far: ${money(x.invested)}` : `Invested ${money(x.invested)} · ${signed(gain)}${x.invested ? ` (${((gain / x.invested) * 100).toFixed(1)}%)` : ''}`}>
          <MoneyInput value={value} onChange={(v) => (setValue(v), setError(''))} autoFocus />
        </Field>
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save value</Button>
        </div>
      </form>
    </Modal>
  )
}
