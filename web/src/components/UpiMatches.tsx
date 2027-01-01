import { Link2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { formatDate, formatMonth } from '../lib/dates'

/** "December 2026": a bill month, named by its due date. */
const monthOf = (due: string) => formatMonth(`${due.slice(0, 7)}-01`)
import { money } from '../lib/format'
import { billChoicesFor, findMatches, needsMonthChoice, targetKey, targetName, type MatchSuggestion, type MatchTarget } from '../lib/matching'
import { owerFor } from '../lib/settle'
import { savingsChoicesFor } from '../lib/savingsMatch'
import { amountOn, scheduleText } from '../lib/sip'
import { useStore } from '../store/AppStore'
import type { UpiTransaction } from '../types'
import { Badge, Button, Card, CardHeader, Input, Modal, TextLink, cx } from './ui'

/** "These UPI payments look like bill / subscription payments": accept to mark them paid. */
export function UpiMatches({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { data, today, linkUpiPayment, dismissUpiMatches } = useStore()
  const matches = useMemo(() => findMatches(data, today), [data, today])
  const [showAll, setShowAll] = useState(false)
  if (!matches.length) return null
  const shown = compact ? matches.slice(0, 3) : showAll ? matches : matches.slice(0, 5)
  // Settle up: a payment for a bill or subscription someone else is responsible for makes them owe the payer.
  const owerOf = (m: MatchSuggestion) => owerFor(m.target.kind === 'bill' ? m.target.bill : m.target.sub, m.tx.paidByUserId)
  const name = (id: string) => (id === data.currentUserId ? 'you' : (data.users.find((u) => u.id === id)?.name ?? 'someone'))
  // A payment that could be for more than one month of a bill waits for the person to say which.
  const sure = matches.filter((m) => !needsMonthChoice(m))
  const owing = sure.filter((m) => owerOf(m)).length

  const accept = (m: MatchSuggestion, target: MatchTarget = m.target) =>
    linkUpiPayment(m.tx.id, target.kind === 'bill' ? { kind: 'bill', occurrenceId: target.occurrenceId } : { kind: 'subscription', subscriptionId: target.subscriptionId })

  return (
    <Card className={className}>
      <CardHeader
        title={`${matches.length} UPI payment${matches.length > 1 ? 's' : ''} look like bill payments`}
        subtitle="Confirm to mark the bill or subscription paid — no need to enter it twice."
        icon={Link2}
        action={
          !compact && sure.length > 1 ? (
            <Button size="sm" variant="secondary" onClick={() => sure.forEach((m) => accept(m))} title={owing ? `${owing} of them will be added to Settle up` : undefined}>
              Confirm {sure.length === matches.length ? 'all' : `these ${sure.length}`}{owing ? ` · ${owing} to Settle up` : ''}
            </Button>
          ) : compact ? (
            <TextLink to="/upi">{matches.length > 3 ? `All ${matches.length}` : 'UPI payments'}</TextLink>
          ) : undefined
        }
      />
      <ul className="divide-y divide-slate-100">
        {shown.map((m) => (
          <li key={m.tx.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
              <p className="text-slate-800">
                <span className="font-semibold">{money(m.tx.amount)}</span> to <span className="font-medium">{m.tx.merchantRaw}</span>
                <span className="text-slate-500"> on {formatDate(m.tx.date)}</span>
              </p>
              {needsMonthChoice(m) ? (
                <p className="mt-0.5 text-slate-600">
                  → {targetName(m.target)} <span className="font-medium text-amber-700">· for which month? {m.options.length} are unpaid</span>
                </p>
              ) : (
                <p className="mt-0.5 text-slate-600">
                  → {targetName(m.target)}{' '}
                  <span className="text-slate-500">
                    ({m.target.kind === 'bill' ? 'due' : 'renews'} {formatDate(m.target.dueDate)}, {money(m.target.expected)})
                  </span>
                </p>
              )}
              {owerOf(m) && (
                <p className="mt-0.5 text-xs text-brand-700">
                  {name(owerOf(m)!) === 'you' ? 'You' : name(owerOf(m)!)} will owe {name(m.tx.paidByUserId)} {money(m.tx.amount)} (Settle up)
                </p>
              )}
              <div className="mt-1 flex flex-wrap gap-1">
                {m.reasons.map((r) => (
                  <Badge key={r} tone="emerald">
                    {r}
                  </Badge>
                ))}
              </div>
            </div>
            {needsMonthChoice(m) ? (
              <div className="flex shrink-0 flex-wrap gap-2" role="group" aria-label={`For which month of ${targetName(m.target)}?`}>
                {m.options.map((o, i) => (
                  <Button key={targetKey(o)} size="sm" variant={i === 0 ? 'primary' : 'secondary'} onClick={() => accept(m, o)} title={`Due ${formatDate(o.dueDate)}, ${money(o.expected)}`}>
                    {monthOf(o.dueDate)}
                    {i === 0 ? ' (oldest unpaid)' : ''}
                  </Button>
                ))}
                <Button size="sm" variant="ghost" icon={X} onClick={() => dismissUpiMatches([m.tx.id])}>
                  Neither
                </Button>
              </div>
            ) : (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="ghost" icon={X} onClick={() => dismissUpiMatches([m.tx.id])}>
                  Not this
                </Button>
                <Button size="sm" onClick={() => accept(m)}>
                  Mark paid
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {!compact && matches.length > 5 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="w-full border-t border-slate-100 px-5 py-2.5 text-sm font-medium text-brand-600 hover:bg-slate-50">
          {showAll ? 'Show fewer' : `Show all ${matches.length}`}
        </button>
      )}
    </Card>
  )
}

/**
 * "This paid a bill…": link a UPI payment to a bill or subscription by hand, when nothing matched it on its own
 * (the statement says "PAYMENTMonth", or it was paid weeks from the due date). An unpaid one is marked paid on
 * the UPI payment's date; one already marked paid is linked to that payment. Either way it then counts once.
 */
/** "This was a savings instalment…": the goal or SIP a UPI payment went into, so it counts once, as saved. */
export function LinkToSavingsModal({ tx, onClose }: { tx: UpiTransaction; onClose: () => void }) {
  const { data, linkUpiToSavings } = useStore()
  const { recorded, goals } = useMemo(() => savingsChoicesFor(data, tx), [data, tx])
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shownRecorded = recorded.filter((c) => !q || c.goal.name.toLowerCase().includes(q)).slice(0, 8)
  const shownGoals = goals.filter((c) => !q || c.goal.name.toLowerCase().includes(q)).slice(0, 12)
  const row = 'flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:border-brand-300 hover:bg-brand-50/40'
  const pick = (link: Parameters<typeof linkUpiToSavings>[1]) => {
    linkUpiToSavings(tx.id, link)
    onClose()
  }
  return (
    <Modal open onClose={onClose} title="Which savings goal or SIP was this?" description={`${money(tx.amount)} to ${tx.merchantNormalised || tx.merchantRaw} on ${formatDate(tx.date)}`}>
      {goals.length + recorded.length > 4 && (
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search savings goals and SIPs" aria-label="Search savings goals and SIPs" autoFocus />
      )}
      {shownRecorded.length > 0 && (
        <>
          <p className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-500">Already recorded · linked so it counts once</p>
          <ul className="mt-2 space-y-1.5">
            {shownRecorded.map(({ entry, goal, same }) => (
              <li key={entry.id}>
                <button type="button" className={row} onClick={() => pick({ entryId: entry.id })}>
                  <span className="min-w-0">
                    <span className="block font-medium text-slate-900">{goal.name}</span>
                    <span className="block text-xs text-slate-500">
                      {entry.source === 'auto' ? 'Auto-debit instalment' : entry.source === 'top-up' ? 'Top-up' : 'Instalment'} of {formatDate(entry.date)}
                    </span>
                  </span>
                  <span className={cx('tabular shrink-0', same ? 'font-semibold text-emerald-700' : 'text-slate-700')}>{money(entry.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-500">Record as a new instalment · on {formatDate(tx.date)}</p>
      {shownGoals.length ? (
        <ul className="mt-2 space-y-1.5">
          {shownGoals.map(({ goal, same }) => (
            <li key={goal.id}>
              <button type="button" className={row} onClick={() => pick({ goalId: goal.id })}>
                <span className="min-w-0">
                  <span className="block font-medium text-slate-900">{goal.name}</span>
                  <span className="block text-xs text-slate-500">{amountOn(goal, tx.date) > 0 ? scheduleText(goal, money(amountOn(goal, tx.date))) : 'No fixed instalment'}</span>
                </span>
                <span className={cx('tabular shrink-0', same ? 'font-semibold text-emerald-700' : 'text-slate-700')}>{money(tx.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-500">{q ? 'No savings goal or SIP with that name.' : 'No active savings goal or SIP. Add one on the Savings page first.'}</p>
      )}
      <p className="mt-4 text-xs text-slate-500">The payment is sorted as SIP / Investments and counts once, as saved: not again from the statement.</p>
    </Modal>
  )
}

export function LinkToBillModal({ tx, onClose }: { tx: UpiTransaction; onClose: () => void }) {
  const { data, today, linkUpiPayment, linkUpiToPayment } = useStore()
  const { unpaid, recorded } = useMemo(() => billChoicesFor(data, today, tx), [data, today, tx])
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shownUnpaid = unpaid.filter((t) => !q || targetName(t).toLowerCase().includes(q)).slice(0, 12)
  const shownRecorded = recorded.filter((r) => !q || r.name.toLowerCase().includes(q)).slice(0, 6)
  // A bill with more than one unpaid month: its oldest is labelled (they're listed oldest first).
  const months = new Map<string, MatchTarget[]>()
  for (const t of shownUnpaid) if (t.kind === 'bill') months.set(t.bill.id, [...(months.get(t.bill.id) ?? []), t])
  const oldest = new Set([...months.values()].filter((l) => l.length > 1).map((l) => targetKey(l[0])))
  const row = 'flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:border-brand-300 hover:bg-brand-50/40'
  return (
    <Modal open onClose={onClose} title="Which bill did this pay?" description={`${money(tx.amount)} to ${tx.merchantNormalised || tx.merchantRaw} on ${formatDate(tx.date)}`}>
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search bills and subscriptions" aria-label="Search bills and subscriptions" autoFocus />
      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-500">Not paid yet · marked paid on {formatDate(tx.date)}</p>
      {shownUnpaid.length ? (
        <ul className="mt-2 space-y-1.5">
          {shownUnpaid.map((t) => (
            <li key={targetKey(t)}>
              <button
                type="button"
                className={row}
                onClick={() => {
                  linkUpiPayment(tx.id, t.kind === 'bill' ? { kind: 'bill', occurrenceId: t.occurrenceId } : { kind: 'subscription', subscriptionId: t.subscriptionId })
                  onClose()
                }}
              >
                <span className="min-w-0">
                  <span className="block font-medium text-slate-900">{targetName(t)}</span>
                  <span className="block text-xs text-slate-500">
                    {t.kind === 'bill' ? 'Due' : 'Renews'} {formatDate(t.dueDate)}
                    {oldest.has(targetKey(t)) && <span className="font-medium text-amber-700"> · oldest unpaid</span>}
                  </span>
                </span>
                <span className={cx('tabular shrink-0', Math.abs(t.expected - tx.amount) < 1 ? 'font-semibold text-emerald-700' : 'text-slate-700')}>{money(t.expected)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-500">No unpaid bill or renewal around {formatDate(tx.date)}{q ? ' with that name' : ''}.</p>
      )}
      {shownRecorded.length > 0 && (
        <>
          <p className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-500">Already marked paid · linked so it counts once</p>
          <ul className="mt-2 space-y-1.5">
            {shownRecorded.map((r) => (
              <li key={r.payment.id}>
                <button
                  type="button"
                  className={row}
                  onClick={() => {
                    linkUpiToPayment(tx.id, r.payment.id)
                    onClose()
                  }}
                >
                  <span className="min-w-0">
                    <span className="block font-medium text-slate-900">{r.name}</span>
                    <span className="block text-xs text-slate-500">Paid {formatDate(r.payment.paidOn)}</span>
                  </span>
                  <span className={cx('tabular shrink-0', Math.abs(r.payment.amount - tx.amount) < 1 ? 'font-semibold text-emerald-700' : 'text-slate-700')}>{money(r.payment.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-4 text-xs text-slate-500">If the bill has no UPI ID yet, it remembers this payee's, so next month's payment is matched by itself.</p>
    </Modal>
  )
}
