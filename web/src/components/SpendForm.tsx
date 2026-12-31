import { Plus } from 'lucide-react'
import { useState } from 'react'
import { normaliseMerchant } from '../lib/upi'
import { planCategories, planCategory, planCategoryOfUpi, planNoteExample, planToUpi, subcategoriesOf, subGroupInfo, subGroupOfUpi, type PlanCategory, type SubGroup } from '../lib/plan'
import { useStore } from '../store/AppStore'
import type { Id, UpiTransaction } from '../types'
import { Button, Field, Input, Modal, MoneyInput, Select, cx } from './ui'

/** The categories someone can add a spend to by hand (subscriptions come from the Subscriptions page). */
const spendCategories = planCategories.filter((c) => c.value !== 'subscriptions')

/** Category buttons: emoji, colour dot and name. */
export function CategoryGrid({ value, onChange }: { value: PlanCategory | ''; onChange: (c: PlanCategory) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Category">
      {spendCategories.map((c) => (
        <button
          key={c.value}
          type="button"
          role="radio"
          aria-checked={value === c.value}
          onClick={() => onChange(c.value)}
          className={cx(
            'flex flex-col items-center gap-1 rounded-xl px-1.5 py-2.5 text-center text-xs font-medium ring-1 ring-inset transition-colors',
            value === c.value ? 'bg-brand-50 text-brand-800 ring-2 ring-brand-500' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
          )}
        >
          <span className="text-lg leading-none" aria-hidden>
            {c.emoji}
          </span>
          <span className="leading-tight">{c.label}</span>
        </button>
      ))}
    </div>
  )
}

/** Subcategory chips for one category, plus "＋ New" to add one on the spot. */
export function SubcategoryChips({ category, value, onChange, addOnly }: { category: SubGroup; value: string; onChange: (id: string) => void; addOnly?: boolean }) {
  const { data, saveSubcategory } = useStore()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const subs = addOnly ? [] : subcategoriesOf(data, category)
  const add = () => {
    if (!name.trim()) return setAdding(false)
    onChange(saveSubcategory({ category, name }))
    setName('')
    setAdding(false)
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {subs.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onChange(value === s.id ? '' : s.id)}
          aria-pressed={value === s.id}
          className={cx(
            'rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition-colors',
            value === s.id ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
          )}
        >
          {s.name}
        </button>
      ))}
      {adding ? (
        <span className="flex items-center gap-1">
          <Input
            autoFocus
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            // Clicking away from an empty box puts the "New" button back.
            onBlur={() => !name.trim() && setAdding(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              }
              if (e.key === 'Escape') setAdding(false)
            }}
            placeholder="New subcategory"
            aria-label="New subcategory"
            className="h-7 w-40 py-1 text-xs"
          />
          <Button size="sm" variant="secondary" onClick={add}>
            Add
          </Button>
        </span>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-brand-600 border border-dashed border-brand-300 hover:bg-brand-50">
          <Plus className="size-3" /> New
        </button>
      )}
    </div>
  )
}

/** "Add spend": cash, a card, a UPI payment that isn't on a statement… Counts against its category and the month's total. */
export function AddSpendModal({ onClose, initialCategory }: { onClose: () => void; initialCategory?: PlanCategory }) {
  const { data, today, addUpiTransaction } = useStore()
  const [amount, setAmount] = useState<number | ''>('')
  const [category, setCategory] = useState<PlanCategory | ''>(initialCategory ?? '')
  const [sub, setSub] = useState('')
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const [paidBy, setPaidBy] = useState<Id>(data.currentUserId)
  const [error, setError] = useState('')
  const people = data.users.filter((u) => !data.household || data.household.members.some((m) => m.userId === u.id && m.status === 'active'))

  const save = () => {
    if (amount === '' || amount <= 0) return setError('Enter how much was spent.')
    if (!category) return setError('Pick a category.')
    if (date > today) return setError('The date can’t be in the future.')
    const subName = sub ? (subcategoriesOf(data, category).find((s) => s.id === sub)?.name ?? '') : ''
    const title = note.trim() || subName || planCategory[category].label
    addUpiTransaction({
      date,
      merchantRaw: title,
      merchantNormalised: normaliseMerchant(title) || title,
      amount: Math.round(amount * 100) / 100,
      direction: 'debit',
      category: planToUpi[category],
      categorySource: 'manual',
      reviewStatus: 'confirmed',
      sourceType: 'manual',
      paidByUserId: paidBy,
      note: note.trim() || undefined,
      subcategoryId: sub || category,
    })
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Add spend"
      description="Cash, card or anything not on a statement. It counts against its category and this month’s total."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Add spend</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Amount">
          <MoneyInput autoFocus value={amount} onChange={(v) => (setAmount(v), setError(''))} placeholder="0" className="text-lg" />
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-700">Category</p>
          <CategoryGrid value={category} onChange={(c) => (setCategory(c), setSub(''), setError(''))} />
        </div>
        {category && (
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700">
              Subcategory <span className="font-normal text-slate-400">(optional)</span>
            </p>
            <SubcategoryChips category={category} value={sub} onChange={setSub} />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date">
            <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </Field>
          {people.length > 1 && (
            <Field label="Who paid">
              <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
                {people.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.id === data.currentUserId ? `${u.name} (you)` : u.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <Field label="What was it for? (optional)">
          <Input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={planNoteExample(category) || 'e.g. weekly vegetables, auto to the station'} />
        </Field>
        {error && <p className="text-sm text-rose-600">{error}</p>}
      </div>
    </Modal>
  )
}

/** The subcategory of one UPI payment, from its category's list (SIPs and transfers have their own). Hidden for money in. */
export function UpiSubcategorySelect({ t }: { t: UpiTransaction }) {
  const { data, updateUpiTransactions, saveSubcategory } = useStore()
  // "＋ New subcategory…" turns the list into a box for the name.
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const category: SubGroup | null = t.direction === 'debit' ? (planCategoryOfUpi(data, t) ?? subGroupOfUpi(t.category)) : null
  if (!category) return null
  // Spends added by hand can sit in a category the UPI one doesn't map to (housing, loans…): keep it.
  const subs = subcategoriesOf(data, category)
  const value = t.subcategoryId && t.subcategoryId !== category ? t.subcategoryId : ''
  const fallback = subGroupOfUpi(t.category)
  const add = () => {
    if (name.trim()) updateUpiTransactions([t.id], { subcategoryId: saveSubcategory({ category, name: name.trim() }) })
    setName('')
    setAdding(false)
  }
  if (adding)
    return (
      <span className="flex items-center gap-1">
        <Input
          autoFocus
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => !name.trim() && setAdding(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add()
            if (e.key === 'Escape') setAdding(false)
          }}
          placeholder={`New ${subGroupInfo(category).noun} subcategory`}
          aria-label="New subcategory"
          className="h-7 w-44 !py-1 !text-xs"
        />
        <Button size="sm" variant="secondary" onClick={add}>
          Add
        </Button>
      </span>
    )
  return (
    <Select
      value={value}
      onChange={(e) => {
        if (e.target.value === NEW_SUB) return setAdding(true)
        updateUpiTransactions([t.id], { subcategoryId: e.target.value || (category !== fallback ? category : null) })
      }}
      aria-label="Subcategory"
      className={cx('!w-auto !py-1 !text-xs', !value && 'text-slate-400')}
    >
      <option value="">{subGroupInfo(category).label}: subcategory…</option>
      {subs.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
      <option value={NEW_SUB}>＋ New subcategory…</option>
    </Select>
  )
}

const NEW_SUB = '__new'
