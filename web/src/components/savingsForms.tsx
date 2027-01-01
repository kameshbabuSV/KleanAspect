import { useState } from 'react'
import { addDays, diffDays, formatDate, parseISO } from '../lib/dates'
import { money, savingsKindLabel } from '../lib/format'
import { goalSaved } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import { amountOn, instalmentDates, savingsLeft, scheduleText, sipFrequencyLabel, monthlyEquivalent, stepUpText } from '../lib/sip'
import type { Id, ISODate, SavingsGoal, SavingsGoalKind, SavingsTransaction, SipAmountChange, SipFrequency, SipStepUp } from '../types'
import { ErrorText, NotificationTimeField, OwnerField, PastDuesField, PrivateField, useMembers, useNotificationTime } from './forms'
import { Button, Field, Input, Modal, MoneyInput, ReminderDaysPicker, Select, Toggle } from './ui'

/** Reminder choices for instalments: on the day, the day before, 2 or 3 days before, a week before. */
const REMIND_PRESETS = [0, 1, 2, 3, 7]

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
/** The first day on or after d that falls on weekday w (0 = Sunday, as getUTCDay). */
const onWeekday = (d: ISODate, w: number) => addDays(d, (w - parseISO(d).getUTCDay() + 7) % 7)

/** "+20%" or "−10%" from one amount to the next. */
const changeText = (from: number, to: number) => (from > 0 && to !== from ? ` (${to > from ? '+' : '−'}${Math.round((Math.abs(to - from) / from) * 1000) / 10}%)` : '')

/** A new amount typed as a figure or as a percentage more than the current one. */
function NewAmountInput({ base, value, onChange }: { base: number; value: number | ''; onChange: (v: number | '') => void }) {
  const [mode, setMode] = useState<'amount' | 'percent'>('amount')
  const [percent, setPercent] = useState<number | ''>('')
  return (
    <div className="flex gap-2">
      <Select aria-label="Change by" value={mode} onChange={(e) => setMode(e.target.value as 'amount' | 'percent')} className="!w-28 shrink-0">
        <option value="amount">Set to</option>
        <option value="percent">% more</option>
      </Select>
      <div className="min-w-0 flex-1">
      {mode === 'amount' ? (
        <MoneyInput aria-label="New instalment" value={value} onChange={onChange} />
      ) : (
        <MoneyInput
          aria-label="Percent more"
          symbol="%"
          value={percent}
          onChange={(p) => {
            setPercent(p)
            onChange(p === '' ? '' : Math.round(base * (1 + p / 100)))
          }}
        />
      )}
      </div>
    </div>
  )
}

/**
 * A SIP's instalment over time: the changes made at the fund house (from a date on) and a yearly step-up.
 * Instalments before a change keep the amount they had.
 */
function AmountChangesField({
  base,
  start,
  changes,
  onChanges,
  stepUp,
  onStepUp,
  today,
}: {
  base: number
  start: ISODate
  changes: SipAmountChange[]
  onChanges: (c: SipAmountChange[]) => void
  stepUp?: SipStepUp
  onStepUp: (s?: SipStepUp) => void
  today: ISODate
}) {
  const [adding, setAdding] = useState(false)
  const [from, setFrom] = useState<ISODate>(today)
  const [amount, setAmount] = useState<number | ''>('')
  const [error, setError] = useState('')
  const sorted = [...changes].sort((a, b) => a.from.localeCompare(b.from))
  const preview = { plannedMonthly: base, startDate: start, createdOn: start, contributionDay: 1, amountChanges: sorted, stepUp } as SavingsGoal
  const add = () => {
    if (!from) return setError('Choose the date the new amount starts.')
    if (from <= start) return setError('Pick a date after the first instalment. To change the starting amount, edit the SIP amount above.')
    if (amount === '' || amount <= 0) return setError('Enter the new instalment amount.')
    onChanges([...sorted.filter((c) => c.from !== from), { from, amount }].sort((a, b) => a.from.localeCompare(b.from)))
    setAdding(false)
    setAmount('')
    setError('')
  }
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3 sm:col-span-2">
      <div>
        <p className="text-sm font-medium text-slate-700">Amount changes</p>
        <p className="text-xs text-slate-500">Raised or lowered the SIP at the fund house? Add the new amount from the date it applies. Earlier instalments keep their amount.</p>
      </div>
      {sorted.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm" aria-label="Amount changes">
          {sorted.map((c) => {
            const before = amountOn(preview, addDays(c.from, -1))
            return (
              <li key={c.from} className="flex items-center justify-between gap-2 py-1.5">
                <span>
                  From {formatDate(c.from)}: <span className="tabular font-medium">{money(c.amount)}</span>
                  <span className="text-slate-500">{changeText(before, c.amount)}</span>
                </span>
                <Button variant="ghost" size="sm" onClick={() => onChanges(sorted.filter((x) => x.from !== c.from))} aria-label={`Remove the change from ${formatDate(c.from)}`}>
                  Remove
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {adding ? (
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Field label="From">
            <Input type="date" value={from} min={addDays(start, 1)} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Amount">
            <NewAmountInput base={from ? amountOn(preview, addDays(from, -1)) : base} value={amount} onChange={setAmount} />
          </Field>
          </div>
          <div className="flex gap-1.5">
            <Button size="sm" onClick={add}>
              Add change
            </Button>
            <Button size="sm" variant="ghost" onClick={() => (setAdding(false), setError(''))}>
              Cancel
            </Button>
          </div>
          <ErrorText>{error}</ErrorText>
        </div>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
          Add an amount change
        </Button>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label="Step up every year" hint={stepUp && stepUp.value > 0 ? `Once a year, every ${formatDate(start).replace(/ \d{4}$/, '')}.` : 'A step-up (top-up) SIP raises the instalment once a year.'}>
          <Select value={stepUp?.by ?? 'none'} onChange={(e) => onStepUp(e.target.value === 'none' ? undefined : { by: e.target.value as SipStepUp['by'], value: stepUp?.value ?? 10 })}>
            <option value="none">No step-up</option>
            <option value="percent">By a percentage</option>
            <option value="amount">By a fixed amount</option>
          </Select>
        </Field>
        {stepUp && (
          <Field label={stepUp.by === 'percent' ? 'Each year, %' : 'Each year, ₹ more'}>
            <MoneyInput symbol={stepUp.by === 'percent' ? '%' : '₹'} value={stepUp.value || ''} onChange={(v) => onStepUp({ ...stepUp, value: v === '' ? 0 : v })} />
          </Field>
        )}
      </div>
    </div>
  )
}

/** Create or edit a savings goal. Maps to POST/PUT /api/savings-goals. */
export function GoalFormModal({
  goal,
  defaultKind = 'emergency',
  onClose,
  onSaved,
}: {
  goal?: SavingsGoal
  defaultKind?: SavingsGoalKind
  onClose: () => void
  onSaved?: (id: Id) => void
}) {
  const { raw, today, saveSavingsGoal } = useStore()
  const members = useMembers()
  const [name, setName] = useState(goal?.name ?? '')
  const [kind, setKind] = useState<SavingsGoalKind>(goal?.kind ?? defaultKind)
  const [target, setTarget] = useState<number | ''>(goal ? goal.targetAmount || '' : '')
  const [autoDebit, setAutoDebit] = useState(goal?.autoDebit ?? true)
  const [folio, setFolio] = useState(goal?.folio ?? '')
  const sip = kind === 'sip'
  const [monthly, setMonthly] = useState<number | ''>(goal?.plannedMonthly ?? '')
  const [day, setDay] = useState<number>(goal?.contributionDay ?? 5)
  const [frequency, setFrequency] = useState<SipFrequency>(goal?.frequency ?? 'monthly')
  const [startDate, setStartDate] = useState<ISODate>(goal?.startDate ?? today)
  // Goals are always monthly; only SIPs choose how often.
  const freq: SipFrequency = sip ? frequency : 'monthly'
  const dated = freq !== 'monthly'
  const [targetDate, setTargetDate] = useState<ISODate | ''>(goal?.targetDate ?? '')
  const [initial, setInitial] = useState<number | ''>('')
  const [responsible, setResponsible] = useState<Id>(goal?.responsibleUserId ?? raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(!!goal?.isPrivate)
  const [owner, setOwner] = useState<Id>(goal?.ownerUserId ?? raw.currentUserId)
  const notifyAt = useNotificationTime(goal?.reminderTime)
  const [changes, setChanges] = useState<SipAmountChange[]>(goal?.amountChanges ?? [])
  const [stepUp, setStepUp] = useState<SipStepUp | undefined>(goal?.stepUp)
  // Unset keeps the default: 2 days before (on the day for a daily SIP).
  const [remindDays, setRemindDays] = useState<number[] | undefined>(goal?.reminderDaysBefore)
  const [error, setError] = useState('')
  // A new monthly SIP or goal that began before today: when it started, so its past instalments or savings can be added.
  const [startedOn, setStartedOn] = useState<ISODate>(today)
  const [paidPast, setPaidPast] = useState(false)
  const firstDate = dated ? startDate : startedOn
  const pastDates =
    !goal && firstDate && firstDate < today && monthly !== '' && monthly > 0
      ? instalmentDates(
          { startDate: firstDate, contributionDay: dated ? Number(firstDate.slice(8, 10)) : day, frequency: freq === 'monthly' ? undefined : freq, createdOn: today } as SavingsGoal,
          // From the first instalment, however long ago: unlike a bill, a SIP's history has no cut-off.
          firstDate,
          addDays(today, -1),
          5000,
        )
      : []

  // A new goal's past savings (when ticked), as entries: they count as saved and can fill this month.
  const pastTxs: SavingsTransaction[] = paidPast && monthly !== '' ? pastDates.map((d) => ({ id: d, goalId: '', type: 'contribution', amount: amountOn({ plannedMonthly: monthly, startDate: firstDate, createdOn: firstDate, amountChanges: changes, stepUp } as SavingsGoal, d), date: d, byUserId: '' })) : []
  const saved = goal ? goalSaved(goal.id, raw.savingsTransactions) : (Number(initial) || 0) + pastTxs.reduce((s, t) => s + t.amount, 0)

  const save = () => {
    if (!name.trim()) return setError(sip ? 'Enter the fund or scheme name.' : 'Give the goal a name.')
    if (!sip && (target === '' || target <= 0)) return setError('Enter the target amount.')
    if (sip && target !== '' && target < 0) return setError('Target can’t be negative.')
    if (sip && (monthly === '' || monthly <= 0)) return setError('Enter the SIP instalment amount.')
    if (monthly === '' || monthly < 0) return setError('Enter how much you plan to set aside each month (0 is fine).')
    if (dated && !startDate) return setError('Choose the date of the first instalment.')
    if (targetDate && targetDate <= today) return setError('The target date should be in the future.')
    if (!goal && initial !== '' && initial < 0) return setError('Already-saved amount can’t be negative.')
    if (sip && stepUp && !(stepUp.value > 0)) return setError(stepUp.by === 'percent' ? 'Enter the yearly step-up percentage.' : 'Enter how much the instalment goes up each year.')
    const id = saveSavingsGoal(
      {
        name: name.trim(),
        kind,
        targetAmount: target === '' ? 0 : target,
        plannedMonthly: monthly,
        contributionDay: dated ? Number(startDate.slice(8, 10)) : day,
        frequency: sip && freq !== 'monthly' ? freq : undefined,
        startDate: dated ? startDate : !goal && startedOn < today ? startedOn : undefined,
        targetDate: targetDate || undefined,
        reminderTime: notifyAt.value,
        reminderDaysBefore: remindDays,
        ownerUserId: owner,
        responsibleUserId: responsible,
        isPrivate,
        ...(sip
          ? { autoDebit, folio: folio.trim() || undefined, amountChanges: changes.length ? changes : undefined, stepUp: stepUp && stepUp.value > 0 ? stepUp : undefined }
          : { autoDebit: undefined, folio: undefined, amountChanges: undefined, stepUp: undefined }),
      },
      goal?.id,
      goal ? undefined : Number(initial) || undefined,
      paidPast && pastDates.length ? pastDates : undefined,
    )
    onSaved?.(id)
    onClose()
  }

  // When the schedule counts from: the first instalment (weekly…), the start of a back-dated SIP, or its creation.
  const firstStart: ISODate = dated ? startDate : (goal ? (goal.startDate ?? goal.createdOn) : startedOn) || today
  const shape = { plannedMonthly: Number(monthly) || 0, startDate: firstStart, createdOn: firstStart, contributionDay: day, frequency: freq === 'monthly' ? undefined : freq, amountChanges: changes, stepUp } as SavingsGoal
  const nowHint = `${today < firstStart ? 'At the start' : 'Now'} ${money(amountOn(shape, today < firstStart ? firstStart : today))}${stepUp && stepUp.value > 0 ? `, ${stepUpText(stepUp, money)}` : ''}.`

  // A quick feasibility hint while typing.
  let hint: string | undefined
  const perMonth = monthly === '' ? 0 : monthlyEquivalent(shape, today)
  if (dated && monthly) hint = `About ${money(Math.round(perMonth))} a month.`
  if (target && perMonth && target > saved) {
    const months = Math.ceil((target - saved) / perMonth)
    hint = `At ${money(Math.round(perMonth))} a month you’ll get there in about ${months} month${months === 1 ? '' : 's'}.`
    if (targetDate) {
      // Count the savings left on the chosen day (this month's included unless already recorded).
      const left = savingsLeft(
        { id: goal?.id ?? '', targetDate, contributionDay: day, frequency: freq === 'monthly' ? undefined : freq } as SavingsGoal,
        goal ? raw.savingsTransactions : pastTxs,
        today,
      )
      const monthsLeft = Math.max(left ?? Math.ceil(diffDays(today, targetDate) / 30.44), 1)
      const needed = Math.ceil((target - saved) / monthsLeft)
      if (needed > perMonth) hint = `To reach it by the target date you’d need about ${money(needed)} a month.`
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={goal ? `Edit ${goal.name}` : sip ? 'Add a SIP' : 'New savings goal'}
      description="A tracker only — it never holds, moves or invests money."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>{goal ? 'Save changes' : sip ? 'Add SIP' : 'Create goal'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={sip ? 'Fund / scheme' : 'Name'}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={sip ? 'e.g. Nifty 50 Index Fund' : 'e.g. Emergency fund'} autoFocus />
        </Field>
        <Field label="Type">
          <Select value={kind} onChange={(e) => setKind(e.target.value as SavingsGoalKind)}>
            {Object.entries(savingsKindLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={sip ? 'Target (optional)' : 'Target amount'} hint={sip ? 'Leave empty for an open-ended SIP.' : undefined}>
          <MoneyInput value={target} onChange={setTarget} placeholder={sip ? 'No target' : undefined} />
        </Field>
        <Field label="Target date (optional)">
          <Input type="date" value={targetDate} min={today} onChange={(e) => setTargetDate(e.target.value)} />
        </Field>
        {sip && (
          <Field label="How often">
            <Select value={frequency} onChange={(e) => setFrequency(e.target.value as SipFrequency)}>
              {Object.entries(sipFrequencyLabel).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field
          label={sip ? (changes.length || stepUp ? 'Starting amount' : dated ? 'SIP amount (each instalment)' : 'SIP amount (monthly)') : 'Planned each month'}
          hint={sip && (changes.length || stepUp) && monthly !== '' ? nowHint : hint}
        >
          <MoneyInput value={monthly} onChange={setMonthly} />
        </Field>
        {dated ? (
          <Field label={freq === 'daily' ? 'Starts on' : 'First instalment'} hint={startDate ? `${scheduleText({ frequency: freq, startDate, contributionDay: day } as SavingsGoal, 'Debited')}${freq === 'daily' ? ' (Mon–Fri)' : ''}.` : undefined}>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
        ) : (
          <Field label={sip ? 'SIP date' : 'Contribution day'} hint={`${sip ? 'The day the instalment is debited each month.' : 'You’ll be reminded on this day each month.'}${day > 28 ? ' In shorter months, the last day of the month.' : ''}`}>
            <Select value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  Day {d}
                  {d === 31 ? ' (last day)' : ''}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {(freq === 'weekly' || freq === 'fortnightly') && startDate && (
          <Field label="Debit day" hint="The weekday it’s debited. The start date moves to the next such day.">
            <Select value={parseISO(startDate).getUTCDay()} onChange={(e) => setStartDate(onWeekday(startDate, Number(e.target.value)))}>
              {WEEKDAYS.map((w, i) => (
                <option key={w} value={(i + 1) % 7}>
                  {w}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {sip && monthly !== '' && monthly > 0 && (
          <AmountChangesField base={monthly} start={firstStart} changes={changes} onChanges={setChanges} stepUp={stepUp} onStepUp={setStepUp} today={today} />
        )}
        {!goal && !dated && (
          <Field label="Started on" hint={sip ? 'Started before today? Pick the date of its first instalment to add the past ones.' : 'Started saving before today? Pick when, to add a saving for each past month.'}>
            <Input type="date" value={startedOn} max={today} onChange={(e) => setStartedOn(e.target.value || today)} />
          </Field>
        )}
        <PastDuesField className="sm:col-span-2" dates={pastDates} paid={paidPast} onPaid={setPaidPast} capped={false} what={sip ? 'This SIP has' : 'This goal has'} noun={sip ? 'instalment' : 'monthly saving'} done={sip ? 'paid' : 'saved'} unpaid="leave it to record them yourself later" />
        {!goal && (
          <Field label={sip ? 'Already invested (optional)' : 'Already saved (optional)'} hint={`Money put aside before ${sip ? 'adding this SIP' : 'adding this goal'}, not counted as any month’s saving. Saved it month by month? Use “Started on” instead.`}>
            <MoneyInput value={initial} onChange={setInitial} placeholder="0" />
          </Field>
        )}
        {sip && (
          <>
            <Field label="Folio number (optional)">
              <Input value={folio} onChange={(e) => setFolio(e.target.value)} />
            </Field>
            <div className="sm:col-span-2">
              <Toggle checked={autoDebit} onChange={setAutoDebit} label="Auto-debit (mandate set up)" description="Each instalment is recorded automatically on its debit date, and you’re reminded to keep the amount in your account." />
            </div>
          </>
        )}
        <PrivateField checked={isPrivate} onChange={setIsPrivate} ownerUserId={goal?.ownerUserId} what={sip ? 'this SIP and its instalments' : 'this goal and its contributions'} className="sm:col-span-2" />
        <OwnerField value={owner} onChange={setOwner} savedOwner={goal?.ownerUserId} isPrivate={isPrivate} className="sm:col-span-2" />
        {members.length > 1 && !isPrivate && (
          <Field label="Responsible" hint="Who makes the monthly contribution.">
            <Select value={responsible} onChange={(e) => setResponsible(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? `${u.name} (you)` : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div role="group" aria-labelledby="remind-days" className="sm:col-span-2">
          <span id="remind-days" className="mb-1 block text-sm font-medium text-slate-700">
            Remind me
          </span>
          <ReminderDaysPicker value={remindDays ?? (freq === 'daily' ? [0] : [2])} onChange={setRemindDays} presets={REMIND_PRESETS} />
          <span className="mt-1 block text-xs text-slate-500">{sip ? 'Before each instalment' : 'Before each monthly saving'}, at the notification time below. Overdue ones are followed up too.</span>
        </div>
        <NotificationTimeField {...notifyAt} what={sip ? 'SIP' : 'goal'} isPrivate={isPrivate} className="sm:col-span-2" />
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

/** The SIP's instalment changes from a date on (raised or lowered at the fund house). Earlier instalments keep theirs. */
export function SipAmountModal({ goal, onClose }: { goal: SavingsGoal; onClose: () => void }) {
  const { today, saveSavingsGoal } = useStore()
  const start = goal.startDate ?? goal.createdOn
  const [from, setFrom] = useState<ISODate>(today > start ? today : addDays(start, 1))
  const [amount, setAmount] = useState<number | ''>('')
  const [error, setError] = useState('')
  const before = from ? amountOn(goal, addDays(from, -1)) : amountOn(goal, today)
  const save = () => {
    if (!from || from <= start) return setError('Pick a date after the first instalment.')
    if (amount === '' || amount <= 0) return setError('Enter the new instalment amount.')
    const amountChanges = [...(goal.amountChanges ?? []).filter((c) => c.from !== from), { from, amount }].sort((a, b) => a.from.localeCompare(b.from))
    saveSavingsGoal({ ...goal, amountChanges }, goal.id)
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Change ${goal.name}'s amount`}
      description="From the date you choose, each instalment is the new amount. Instalments before it keep theirs."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save new amount</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="From" hint={from ? `Until then: ${money(before)} each instalment.` : undefined}>
          <Input type="date" value={from} min={addDays(start, 1)} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="New amount" hint={amount !== '' && amount > 0 ? `${money(amount)}${changeText(before, amount)}` : undefined}>
          <NewAmountInput base={before} value={amount} onChange={setAmount} />
        </Field>
      </div>
      {goal.stepUp && goal.stepUp.value > 0 && <p className="mt-3 text-xs text-slate-500">The yearly step-up carries on from the new amount.</p>}
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}
