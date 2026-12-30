import { HeartHandshake, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { ageLabel, dependentLabel, relationshipSuggestions } from '../lib/dependents'
import { money } from '../lib/format'
import { monthOf, spentOnDependents } from '../lib/plan'
import { useStore } from '../store/AppStore'
import type { Dependent, Id } from '../types'
import { RowMenu } from './RowMenu'
import { Button, Card, CardHeader, Field, Input, Modal, Select, useConfirm } from './ui'

/** People the household looks after who don't use the app. Anyone on the login can add them. */
export function DependentsCard() {
  const { data, today, deleteDependent } = useStore()
  const [editing, setEditing] = useState<Dependent | 'new' | null>(null)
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
      {confirmDialog}
    </Card>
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
