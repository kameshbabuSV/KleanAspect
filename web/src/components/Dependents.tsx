import { HeartHandshake, Pencil, Plus, Syringe, Trash2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { ageLabel, dependentLabel, relationshipSuggestions } from '../lib/dependents'
import { money } from '../lib/format'
import { monthOf, spentOnDependents } from '../lib/plan'
import { formatDate } from '../lib/dates'
import { vaccineSchedule, vaccineSource, vaccineTitle, visitDate } from '../lib/vaccines'
import { useStore } from '../store/AppStore'
import type { Dependent, Id } from '../types'
import { RowMenu } from './RowMenu'
import { Button, Card, CardHeader, Field, Input, Modal, Select, useConfirm } from './ui'

/** People the household looks after who don't use the app. Anyone on the login can add them. */
export function DependentsCard() {
  const { data, today, deleteDependent } = useStore()
  const [editing, setEditing] = useState<Dependent | 'new' | null>(null)
  const [vaccines, setVaccines] = useState<Dependent | null>(null)
  const [confirm, confirmDialog] = useConfirm()
  const spent = useMemo(() => spentOnDependents(data, monthOf(today)), [data, today])
  const people = data.dependents

  const askRemove = (d: Dependent) =>
    confirm({
      title: `Remove ${d.name}?`,
      confirmLabel: 'Remove',
      message: `${d.name} comes off this list. Bills and spends that were for them stay, and count as the household’s own.`,
      onConfirm: () => deleteDependent(d.id),
    })

  return (
    <Card>
      <CardHeader
        title="People you look after"
        icon={HeartHandshake}
        subtitle="Family who don’t use the app, such as a child or parents. Bills and spends can say they were for them."
        action={
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => setEditing('new')}>
            Add person
          </Button>
        }
      />
      {people.length ? (
        <ul className="divide-y divide-slate-100" aria-label="People you look after">
          {people.map((d) => {
            const age = ageLabel(d.birthDate, today)
            const amount = spent.get(d.id) ?? 0
            return (
              <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">{d.name}</p>
                  <p className="truncate text-xs text-slate-500">{[d.relationship, age].filter(Boolean).join(' · ') || 'Looked after'}</p>
                </div>
                <div className="text-right">
                  <p className="tabular text-sm font-semibold text-slate-900">{money(amount)}</p>
                  <p className="text-xs text-slate-500">this month</p>
                </div>
                <RowMenu
                  label={`More actions for ${d.name}`}
                  items={[
                    { label: 'Edit', icon: Pencil, onClick: () => setEditing(d) },
                    isChild(d, today) && { label: 'Vaccination reminders', icon: Syringe, onClick: () => setVaccines(d) },
                    { label: 'Remove', icon: Trash2, danger: true, separated: true, onClick: () => askRemove(d) },
                  ]}
                />
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-slate-500">
          Add your child, your parents or a brother at college. Then a bill or a spend can say who it was for, and you see what goes on each of them every month.
        </p>
      )}
      {editing && <DependentModal person={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {vaccines && <VaccineModal child={vaccines} onClose={() => setVaccines(null)} />}
      {confirmDialog}
    </Card>
  )
}

/** Born in the last 13 years: the schedule still has visits ahead. */
const isChild = (d: Dependent, today: string) => !!d.birthDate && d.birthDate <= today && d.birthDate > `${Number(today.slice(0, 4)) - 13}${today.slice(4)}`

/** The childhood vaccination schedule from a birth date, added as personal reminders about the child. */
function VaccineModal({ child, onClose }: { child: Dependent; onClose: () => void }) {
  const { data, today, addCustomReminder } = useStore()
  const visits = vaccineSchedule.map((v) => {
    const date = visitDate(child.birthDate!, v)
    const title = vaccineTitle(child.name, v)
    const added = data.customReminders.some((c) => c.forDependentId === child.id && c.title === title)
    return { v, date, title, added, past: date < today }
  })
  const [picked, setPicked] = useState(() => new Set(visits.filter((x) => !x.added && !x.past).map((x) => x.v.key)))
  const toggle = (key: string) =>
    setPicked((p) => {
      const next = new Set(p)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const add = () => {
    for (const x of visits) {
      if (!picked.has(x.v.key) || x.added) continue
      addCustomReminder({ title: x.title, date: x.date, notes: x.v.vaccines, isPrivate: false, forDependentId: child.id })
    }
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Vaccination reminders for ${child.name}`}
      description={vaccineSource}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={add} disabled={!picked.size}>
            {picked.size ? `Add ${picked.size} reminder${picked.size === 1 ? '' : 's'}` : 'Nothing to add'}
          </Button>
        </>
      }
    >
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" aria-label="Vaccination visits">
        {visits.map((x) => (
          <li key={x.v.key} className="px-3 py-2.5">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 size-4 rounded border-slate-300"
                checked={x.added || picked.has(x.v.key)}
                disabled={x.added}
                onChange={() => toggle(x.v.key)}
                aria-label={`${x.v.age} visit`}
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="text-sm font-medium text-slate-800">{x.v.age}</span>
                  <span className={x.past ? 'text-xs text-slate-400' : 'text-xs text-slate-600'}>
                    {formatDate(x.date)}
                    {x.added ? ' · added' : x.past ? ' · past' : ''}
                  </span>
                </span>
                <span className="block text-xs text-slate-500">{x.v.vaccines}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">Past visits are left unticked. Tick one if it’s still to be done. Each reminder goes to Reminders, about {child.name}.</p>
    </Modal>
  )
}

function DependentModal({ person, onClose }: { person?: Dependent; onClose: () => void }) {
  const { today, saveDependent } = useStore()
  const [name, setName] = useState(person?.name ?? '')
  const [relationship, setRelationship] = useState(person?.relationship ?? '')
  const [birthDate, setBirthDate] = useState(person?.birthDate ?? '')
  const [error, setError] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Enter their name.')
    if (birthDate && birthDate > today) return setError('The birth date can’t be in the future.')
    saveDependent({ name, relationship, birthDate: birthDate || undefined }, person?.id)
    onClose()
  }
  return (
    <Modal open onClose={onClose} title={person ? `Edit ${person.name}` : 'Add someone you look after'} description="They don’t get a profile or a PIN, and never owe anything in Settle up.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Name">
          <Input value={name} onChange={(e) => (setName(e.target.value), setError(''))} autoFocus maxLength={80} placeholder="First name" />
        </Field>
        <Field label="Relationship (optional)">
          <Input value={relationship} onChange={(e) => setRelationship(e.target.value)} maxLength={40} list="dependent-relationships" placeholder="e.g. Son, Parents" />
          <datalist id="dependent-relationships">
            {relationshipSuggestions.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </Field>
        <Field label="Birth date (optional)" hint="Shows their age.">
          <Input type="date" value={birthDate} max={today} onChange={(e) => (setBirthDate(e.target.value), setError(''))} />
        </Field>
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">{person ? 'Save changes' : 'Add'}</Button>
        </div>
      </form>
    </Modal>
  )
}

/** "Spent on": the household, or one of the people it looks after. Shown only once someone is on the list. */
export function SpentOnField({ value, onChange, className }: { value: Id | ''; onChange: (id: Id | '') => void; className?: string }) {
  const { data } = useStore()
  if (!data.dependents.length && !value) return null
  return (
    <Field label="Spent on" hint="Who this was for, if it was for someone you look after." className={className}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">The household</option>
        {data.dependents.map((d) => (
          <option key={d.id} value={d.id}>
            {dependentLabel(d)}
          </option>
        ))}
      </Select>
    </Field>
  )
}

/** Monthly budget: what went on each person the household looks after that month. */
export function DependentSpendCard({ month }: { month: string }) {
  const { data } = useStore()
  const spent = useMemo(() => spentOnDependents(data, month), [data, month])
  if (!data.dependents.length) return null
  const total = [...spent.values()].reduce((a, b) => a + b, 0)
  return (
    <Card>
      <CardHeader title="Spent on people you look after" subtitle={total ? `${money(Math.round(total))} this month` : 'Nothing marked for them this month'} icon={HeartHandshake} />
      <ul className="divide-y divide-slate-100" aria-label="Spent on each person">
        {data.dependents.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
            <span className="text-slate-700">{dependentLabel(d)}</span>
            <span className="tabular font-medium text-slate-900">{money(Math.round(spent.get(d.id) ?? 0))}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
