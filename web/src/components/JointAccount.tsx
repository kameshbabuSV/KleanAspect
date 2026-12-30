import { Landmark, Minus, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { formatDate } from '../lib/dates'
import { money } from '../lib/format'
import { monthOf } from '../lib/plan'
import { paidFromPot, potBalance, putIntoPot } from '../lib/pot'
import { useStore } from '../store/AppStore'
import type { Id, ISODate } from '../types'
import { RowMenu } from './RowMenu'
import { Button, Card, CardHeader, Field, Input, Modal, MoneyInput, Person, Select, cx, useConfirm } from './ui'

/**
 * The household's joint account (a shared pot): what each person put in this month, what was paid from it, and the
 * balance. Bills and subscriptions marked "Paid from: the joint account" come out of it and owe nobody anything.
 */
export function JointAccountCard({ members }: { members: Id[] }) {
  const { data, today, deletePotEntry } = useStore()
  const [adding, setAdding] = useState<'deposit' | 'withdrawal' | null>(null)
  const [confirm, confirmDialog] = useConfirm()
  const month = monthOf(today)
  const used = data.potEntries.length > 0
  const balance = potBalance(data)
  const recent = [...data.potEntries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
  const name = (id: Id) => data.users.find((u) => u.id === id)?.name.split(' ')[0] ?? 'Someone'

  return (
    <Card>
      <CardHeader
        title="Joint account"
        icon={Landmark}
        subtitle={used ? `${money(Math.round(balance))} in it now` : 'If you put money into a shared account and pay bills from it, keep track of it here.'}
        action={
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => setAdding('deposit')}>
            Put money in
          </Button>
        }
      />
      {used && (
        <div className="space-y-3 px-5 py-4 text-sm">
          <ul className="space-y-1.5" aria-label="Put in this month">
            {members.map((id) => (
              <li key={id} className="flex items-center justify-between">
                <Person userId={id} />
                <span className="tabular font-medium text-slate-900">{money(Math.round(putIntoPot(data, id, month)))} in this month</span>
              </li>
            ))}
          </ul>
          <p className="flex justify-between border-t border-slate-100 pt-2 text-slate-600">
            <span>Paid from it this month</span>
            <span className="tabular font-medium text-slate-900">{money(Math.round(paidFromPot(data, month)))}</span>
          </p>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100" aria-label="Joint account entries">
            {recent.map((e) => (
              <li key={e.id} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-xs text-slate-600">
                  {formatDate(e.date)} · {name(e.userId)} {e.kind === 'deposit' ? 'put in' : 'took out'}
                  {e.note ? ` · ${e.note}` : ''}
                </span>
                <span className={cx('tabular text-xs font-medium', e.kind === 'deposit' ? 'text-emerald-700' : 'text-slate-700')}>
                  {e.kind === 'deposit' ? '+' : '−'}
                  {money(e.amount)}
                </span>
                <RowMenu
                  label="Entry actions"
                  items={[
                    {
                      label: 'Delete',
                      icon: Trash2,
                      danger: true,
                      onClick: () =>
                        confirm({ title: 'Delete this entry?', confirmLabel: 'Delete', message: `${money(e.amount)} on ${formatDate(e.date)} comes off the joint account.`, onConfirm: () => deletePotEntry(e.id) }),
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setAdding('withdrawal')} className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
            <Minus className="size-3" /> Took money out
          </button>
        </div>
      )}
      {adding && <PotEntryModal kind={adding} members={members} onClose={() => setAdding(null)} />}
      {confirmDialog}
    </Card>
  )
}

function PotEntryModal({ kind, members, onClose }: { kind: 'deposit' | 'withdrawal'; members: Id[]; onClose: () => void }) {
  const { data, today, savePotEntry } = useStore()
  const [amount, setAmount] = useState<number | ''>('')
  const [date, setDate] = useState<ISODate>(today)
  const [userId, setUserId] = useState<Id>(data.currentUserId)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const save = () => {
    if (amount === '' || amount <= 0) return setError('Enter the amount.')
    if (date > today) return setError('The date can’t be in the future.')
    savePotEntry({ kind, amount, date, userId, note })
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={kind === 'deposit' ? 'Money into the joint account' : 'Money out of the joint account'}
      description={kind === 'deposit' ? 'It counts as their share of the household’s costs this month.' : 'For money taken out for something else. Bills paid from it are recorded when you mark them paid.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount">
          <MoneyInput value={amount} onChange={(v) => (setAmount(v), setError(''))} autoFocus />
        </Field>
        <Field label="Date">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {members.length > 1 && (
          <Field label={kind === 'deposit' ? 'Who put it in' : 'Who took it out'}>
            <Select value={userId} onChange={(e) => setUserId(e.target.value)}>
              {members.map((id) => (
                <option key={id} value={id}>
                  {id === data.currentUserId ? 'You' : (data.users.find((u) => u.id === id)?.name ?? 'Someone')}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Note (optional)" className={members.length > 1 ? undefined : 'sm:col-span-2'}>
          <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. December share" />
        </Field>
      </div>
      {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
    </Modal>
  )
}
