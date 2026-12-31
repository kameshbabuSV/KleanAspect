import { AlertTriangle, CheckCircle2, ChevronLeft, Copy, FileSpreadsheet, Lock } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { formatDate } from '../lib/dates'
import { money } from '../lib/format'
import { categorise, normaliseMerchant, parseStatementCsv, parseStatementPdf, upiCategories, upiCategoryLabel, upiNoteExample, upiNotePlaceholder, type ParsedRow, type ParseResult } from '../lib/upi'
import { canSetUpiFor, usualFor } from '../lib/settle'
import { recordedPaymentsFor, type RecordedMatch } from '../lib/matching'
import { savingsChoicesFor, suggestSavingsLinks, type SavingsLink } from '../lib/savingsMatch'
import { subGroupOfUpi } from '../lib/plan'
import { SubcategoryChips } from './SpendForm'
import { useStore, type UpiImportRow } from '../store/AppStore'
import type { Id, ISODate, ReviewStatus, UpiCategory } from '../types'
import { ErrorText, PrivateField, useMembers } from './forms'
import { PasswordInput } from './PasswordFields'
import { Badge, Button, Field, Input, Modal, MoneyInput, Select, cx } from './ui'

export function CategorySelect({ value, onChange, className, compact }: { value: UpiCategory; onChange: (c: UpiCategory) => void; className?: string; compact?: boolean }) {
  return (
    <Select
      value={value}
      onChange={(e) => onChange(e.target.value as UpiCategory)}
      className={cx(compact && '!py-1 !text-xs', value === 'uncategorized' && 'ring-amber-300', className)}
      aria-label="Category"
    >
      {upiCategories.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </Select>
  )
}

/** Status a row gets when the user saves it from a preview or form. */
function savedStatus(direction: 'debit' | 'credit', category: UpiCategory): ReviewStatus {
  if (direction === 'credit') return 'excluded'
  return category === 'uncategorized' ? 'needs-review' : 'confirmed'
}

// ======================================================================== Import

interface RowState {
  include: boolean
  category: UpiCategory
  /** The user picked the category (vs. accepting the suggestion). */
  changed: boolean
  remember: boolean
  /** Who it was for, when not the payer (goes to Settle up). */
  forUserId?: Id
  /** "What was this for?" — asked when there's no category. */
  note: string
  /** A bill or subscription payment already recorded for this same money: saved linked to it, so it counts once. */
  linkPaymentId?: Id
  /** Finer than the category: "Milk & dairy" under Groceries, or one the household added. */
  subcategoryId?: string
  /** The amount typed in place of the statement's (a misread PDF, a part refund…). */
  amount?: number
  /** A SIP payment's savings goal: a recorded instalment to link, or a goal to record it on. */
  savingsLink?: SavingsLink
}

const linkValue = (l?: SavingsLink) => (!l ? '' : 'entryId' in l ? `e:${l.entryId}` : `g:${l.goalId}`)
const linkFrom = (v: string): SavingsLink | undefined => (v.startsWith('e:') ? { entryId: v.slice(2) } : v.startsWith('g:') ? { goalId: v.slice(2) } : undefined)

/** The amount a row is saved with: the one typed in, else the statement's. */
const amountOf = (r: ParsedRow, st: RowState | undefined) => st?.amount ?? r.amount

/** A statement amount that can be corrected: tap it and type the right one. Empty or zero goes back to the statement's. */
function AmountEdit({ row, st, set, label, sign = '', className }: { row: ParsedRow; st: RowState; set: (key: string, patch: Partial<RowState>) => void; label: string; sign?: string; className?: string }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<number | ''>('')
  const value = amountOf(row, st)
  const done = () => {
    const n = draft === '' ? 0 : Math.round(draft * 100) / 100
    set(row.key, { amount: n > 0 && n !== row.amount ? n : undefined })
    setEditing(false)
  }
  if (editing)
    return (
      <span className="inline-block w-32 shrink-0">
        <MoneyInput
          autoFocus
          value={draft}
          onChange={setDraft}
          onBlur={done}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              done()
            }
            if (e.key === 'Escape') setEditing(false)
          }}
          aria-label={`Amount: ${label}`}
          className="!py-1 text-right"
        />
      </span>
    )
  return (
    <span className="inline-flex shrink-0 flex-col items-end">
      <button
        type="button"
        onClick={() => (setDraft(value), setEditing(true))}
        aria-label={`Change amount: ${label}`}
        title="Change the amount"
        className={cx('tabular rounded decoration-slate-300 decoration-dashed underline-offset-4 hover:underline', className)}
      >
        {sign}
        {money(value)}
      </button>
      {value !== row.amount && <span className="text-[11px] text-slate-400">was {money(row.amount)}</span>}
    </span>
  )
}

const categoryEmoji: Partial<Record<UpiCategory, string>> = {
  food: '🍔',
  groceries: '🛒',
  pharmacy: '💊',
  fuel: '⛽',
  transport: '🚕',
  shopping: '🛍️',
  bills: '💡',
  healthcare: '🩺',
  entertainment: '🎬',
  household: '🏠',
  personal: '👤',
  sip: '📈',
  transfers: '🔁',
}

/**
 * Phones: review an import one payment at a time. Everything about the payment is on one screen with
 * big category buttons; tapping one moves to the next. Afterwards, a short list to check or change any row.
 */
function ReviewOneByOne({
  rows,
  state,
  set,
  needsReview,
  members,
  shared,
  paidBy,
  forOf,
}: {
  rows: ParsedRow[]
  state: Record<string, RowState>
  set: (key: string, patch: Partial<RowState>) => void
  needsReview: (r: ParsedRow) => boolean
  members: ReturnType<typeof useMembers>
  shared: boolean
  paidBy: Id
  forOf: (key: string) => Id
}) {
  const { raw } = useStore()
  // The payments to sort, fixed when the review starts so the list doesn't shift while sorting.
  const [queue, setQueue] = useState<string[]>(() => rows.filter(needsReview).map((r) => r.key))
  const [step, setStep] = useState(0)
  const [sorting, setSorting] = useState(queue.length > 0)
  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows])
  const current = sorting ? byKey.get(queue[step]) : undefined
  const next = () => (step + 1 < queue.length ? setStep(step + 1) : setSorting(false))
  const left = rows.filter((r) => state[r.key] && needsReview(r)).length
  const name = (id: Id) => (id === raw.currentUserId ? 'Me' : (members.find((m) => m.id === id)?.name ?? 'Someone'))

  if (current) {
    const st = state[current.key]
    const canFor = shared && canSetUpiFor(current)
    const forUser = forOf(current.key)
    const usual = canFor && forUser === paidBy ? usualFor(raw, current.merchantNormalised, paidBy) : undefined
    const choose = (category: UpiCategory) => {
      set(current.key, { category, changed: true, include: true, subcategoryId: category === st.category ? st.subcategoryId : undefined })
      // "Always use": the same merchant's other payments in the queue get it too, and are skipped.
      if (st.remember) {
        const same = queue.filter((k, i) => i > step && byKey.get(k)?.merchantNormalised === current.merchantNormalised)
        for (const k of same) set(k, { category, changed: true })
        if (same.length) {
          const rest = queue.filter((k) => !same.includes(k))
          setQueue(rest)
          if (step + 1 >= rest.length) return setSorting(false)
          return setStep(step + 1)
        }
      }
      next()
    }
    return (
      <div data-testid="review-step">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" icon={ChevronLeft} onClick={() => setStep(step - 1)} disabled={step === 0} aria-label="Previous payment" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-800">
              {step + 1} of {queue.length} to sort
            </p>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${((step + 1) / queue.length) * 100}%` }} />
            </div>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setSorting(false)}>
            See all
          </Button>
        </div>

        <div className="mt-3 rounded-xl border border-slate-200 p-3 text-center">
          <p className="text-base font-semibold break-words text-slate-900">{current.merchantNormalised}</p>
          <p className="mt-0.5">
            <AmountEdit row={current} st={state[current.key]} set={set} label={current.merchantNormalised} className="text-2xl font-semibold text-slate-900" />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {formatDate(current.date)}
            {current.time ? ` · ${current.time}` : ''}
          </p>
          <p className="mt-2 text-xs break-all text-slate-400">{current.merchantRaw}</p>
          {!st.changed && <p className="mt-2 text-xs font-medium text-amber-700">{current.suggestion.reason}</p>}
        </div>

        {canFor && (
          <div className="mt-3 flex items-center gap-2 text-sm">
            <span className="text-slate-600">For</span>
            <Select
              value={forUser}
              onChange={(e) => set(current.key, { forUserId: e.target.value })}
              aria-label="For"
              className={cx('!w-auto', forUser !== paidBy && '!bg-sky-50 !text-sky-800 ring-sky-300')}
            >
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {name(u.id)}
                </option>
              ))}
            </Select>
            {usual && (
              <button type="button" className="text-xs font-medium text-brand-700" onClick={() => set(current.key, { forUserId: usual })}>
                Usually {name(usual)}
              </button>
            )}
          </div>
        )}
        <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="size-4 rounded border-slate-300" checked={st.remember} onChange={(e) => set(current.key, { remember: e.target.checked })} />
          Always use for {current.merchantNormalised}
        </label>

        {/* A payment that already has a category (recognised, or come back to): its subcategory, before moving on. */}
        {st.category !== 'uncategorized' && subGroupOfUpi(st.category) && (
          <div className="mt-3">
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">{upiCategoryLabel[st.category]}: which kind? (optional)</p>
            <SubcategoryChips category={subGroupOfUpi(st.category)!} value={st.subcategoryId ?? ''} onChange={(id) => set(current.key, { subcategoryId: id || undefined })} />
          </div>
        )}
        {/* Before the categories: tapping one moves on to the next payment. */}
        <Input
          value={st.note}
          onChange={(e) => set(current.key, { note: e.target.value })}
          placeholder="What was it for? (optional) e.g. milk, fever medicine"
          aria-label="What was this for?"
          maxLength={120}
          className="mt-3"
        />
        <p className="mt-3 text-xs font-medium uppercase tracking-wide text-slate-500">Tap a category</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {upiCategories
            .filter((c) => c.value !== 'uncategorized')
            .map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => choose(c.value)}
                className={cx(
                  'flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1.5 text-center text-xs font-medium leading-tight transition active:scale-95',
                  st.changed && st.category === c.value ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-700 hover:border-brand-300',
                )}
              >
                <span className="text-lg" aria-hidden>
                  {categoryEmoji[c.value]}
                </span>
                {c.label}
              </button>
            ))}
        </div>

        <div className="mt-3 flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={next}>
            Skip for now
          </Button>
          <Button
            variant="ghost"
            className="flex-1 text-rose-600"
            onClick={() => {
              set(current.key, { include: false })
              next()
            }}
          >
            Don’t save
          </Button>
        </div>
      </div>
    )
  }

  // The short list: every payment, tap one to sort or change it.
  return (
    <div data-testid="review-list">
      {left > 0 ? (
        <Button
          className="w-full"
          onClick={() => {
            setQueue(rows.filter(needsReview).map((r) => r.key))
            setStep(0)
            setSorting(true)
          }}
        >
          Sort the {left} left, one at a time
        </Button>
      ) : (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">All sorted. Check the list, then save.</p>
      )}
      <ul className="-mx-5 mt-3 divide-y divide-slate-100 border-y border-slate-100">
        {rows.map((r) => {
          const st = state[r.key]
          const unsorted = st.include && needsReview(r)
          return (
            <li key={r.key} className={cx('flex items-center gap-3 px-5 py-2.5', !st.include && 'opacity-50')}>
              <input
                type="checkbox"
                aria-label={`Save ${r.merchantNormalised}`}
                className="size-4 shrink-0 rounded border-slate-300 accent-brand-600"
                checked={st.include}
                onChange={(e) => set(r.key, { include: e.target.checked })}
              />
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                disabled={r.direction === 'credit'}
                onClick={() => {
                  setQueue([r.key])
                  setStep(0)
                  setSorting(true)
                }}
              >
                <span className="block truncate text-sm font-medium text-slate-900">{r.merchantNormalised}</span>
                <span className={cx('block truncate text-xs', unsorted ? 'font-medium text-amber-700' : 'text-slate-500')}>
                  {formatDate(r.date)} ·{' '}
                  {r.duplicate
                    ? 'Already imported'
                    : r.direction === 'credit'
                      ? 'Money received'
                      : unsorted
                        ? 'Needs a category'
                        : `${categoryEmoji[st.category] ?? ''} ${upiCategoryLabel[st.category]}`}
                  {shared && forOf(r.key) !== paidBy ? ` · for ${name(forOf(r.key))}` : ''}
                </span>
              </button>
              <span className={cx('tabular shrink-0 text-sm font-semibold', r.direction === 'credit' ? 'text-emerald-700' : 'text-slate-900')}>
                {r.direction === 'credit' ? '+' : ''}
                {money(amountOf(r, st))}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Categories offered as quick chips on a card, after the card's own suggestion. */
const quickCategories: UpiCategory[] = ['food', 'groceries', 'shopping', 'personal', 'transfers']

/**
 * Phones and tablets: the whole statement as cards, scrolled up and down only. Payments to the same
 * merchant share one card, so one tap sets all of them. Cards that need a category come first; the
 * recognised ones are one line each, with "Change" to open them.
 */
function ReviewCards({
  rows,
  state,
  set,
  needsReview,
  members,
  shared,
  paidBy,
  forOf,
}: {
  rows: ParsedRow[]
  state: Record<string, RowState>
  set: (key: string, patch: Partial<RowState>) => void
  needsReview: (r: ParsedRow) => boolean
  members: ReturnType<typeof useMembers>
  shared: boolean
  paidBy: Id
  forOf: (key: string) => Id
}) {
  const { raw } = useStore()
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const toggle = (set: Set<string>, key: string) => {
    const n = new Set(set)
    if (n.has(key)) n.delete(key)
    else n.add(key)
    return n
  }
  const name = (id: Id) => (id === raw.currentUserId ? 'Me' : (members.find((m) => m.id === id)?.name ?? 'Someone'))

  // Spending payments grouped by merchant; money received and already-imported rows are listed apart.
  const spending = rows.filter((r) => r.direction === 'debit' && !r.duplicate)
  const byMerchant = new Map<string, ParsedRow[]>()
  for (const r of spending) byMerchant.set(r.merchantNormalised, [...(byMerchant.get(r.merchantNormalised) ?? []), r])
  const groups = [...byMerchant.entries()].map(([merchant, list]) => ({
    merchant,
    list,
  }))
  const unsorted = (g: { list: ParsedRow[] }) => g.list.some((r) => state[r.key]?.include && needsReview(r))
  // Fixed once the review starts, so a card doesn't jump away the moment it's sorted.
  const [firstUnsorted] = useState(() => new Set(groups.filter(unsorted).map((g) => g.merchant)))
  const toSort = groups.filter((g) => firstUnsorted.has(g.merchant))
  const sorted = groups.filter((g) => !firstUnsorted.has(g.merchant))
  // Money in, and rows already in the app (left unticked so nothing counts twice), each in a list of its own.
  const received = rows.filter((r) => r.direction === 'credit' && !r.duplicate)
  const already = rows.filter((r) => r.duplicate)
  const left = rows.filter((r) => state[r.key] && needsReview(r)).length

  const card = (g: { merchant: string; list: ParsedRow[] }) => {
    const first = g.list[0]
    const sts = g.list.map((r) => state[r.key])
    const included = sts.filter((x) => x.include).length
    const total = g.list.reduce((n, r) => n + amountOf(r, state[r.key]), 0)
    const cats = new Set(sts.map((x) => x.category))
    const category = cats.size === 1 ? sts[0].category : undefined
    // The card's subcategory is only shown as picked when every payment has the same one.
    const subs = new Set(sts.map((x) => x.subcategoryId ?? ''))
    const subcategory = subs.size === 1 ? [...subs][0] : ''
    const chosen = sts.some((x) => x.changed)
    const needs = unsorted(g)
    const dates = g.list.map((r) => r.date).sort()
    const canFor = shared && g.list.some((r) => canSetUpiFor(r))
    const forUser = forOf(first.key)
    const suggestion = first.suggestion.category !== 'uncategorized' ? [first.suggestion.category] : []
    const chips = [...new Set([...(category && category !== 'uncategorized' ? [category] : []), ...suggestion, ...quickCategories])].slice(0, 5)
    const setAll = (patch: Partial<RowState>) => g.list.forEach((r) => set(r.key, patch))
    return (
      <li key={g.merchant} className={cx('rounded-xl border p-3', needs ? 'border-amber-300 bg-amber-50/30' : 'border-slate-200', !included && 'opacity-60')} data-testid="review-card">
        <div className="flex items-start gap-3">
          <input
            type="checkbox"
            aria-label={`Save ${g.merchant}`}
            className="mt-1 size-4 shrink-0 rounded border-slate-300 accent-brand-600"
            checked={included > 0}
            onChange={(e) => setAll({ include: e.target.checked })}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <p className="min-w-0 font-semibold break-words text-slate-900">
                {g.merchant}
                {g.list.length > 1 && <span className="font-normal text-slate-500"> · {g.list.length} payments</span>}
              </p>
              {g.list.length === 1 ? (
                <AmountEdit row={first} st={sts[0]} set={set} label={g.merchant} className="font-semibold text-slate-900" />
              ) : (
                <span className="tabular shrink-0 font-semibold text-slate-900">{money(total)}</span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {g.list.length > 1 ? `${formatDate(dates[0])} – ${formatDate(dates.at(-1)!)}` : formatDate(first.date)}
              {!chosen && ` · `}
              {!chosen && <span className={needs ? 'font-medium text-amber-700' : ''}>{first.suggestion.reason}</span>}
            </p>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setAll({ category: c, changed: true, ...(c !== category ? { subcategoryId: undefined } : {}) })}
              aria-pressed={category === c}
              className={cx(
                'inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-[13px] transition active:scale-95',
                category === c ? 'border-brand-500 bg-brand-600 font-medium text-white' : 'border-slate-200 bg-white text-slate-700',
              )}
            >
              <span aria-hidden>{categoryEmoji[c]}</span>
              {upiCategoryLabel[c]}
            </button>
          ))}
          <Select
            value=""
            onChange={(e) => e.target.value && setAll({ category: e.target.value as UpiCategory, changed: true, subcategoryId: undefined })}
            aria-label={`More categories for ${g.merchant}`}
            className="!w-auto !rounded-full !py-1 !text-[13px]"
          >
            <option value="">{category && !chips.includes(category) && category !== 'uncategorized' ? upiCategoryLabel[category] : 'More…'}</option>
            {upiCategories
              .filter((c) => c.value !== 'uncategorized')
              .map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
          </Select>
        </div>

        {(category || canFor) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {chosen && category && category !== 'uncategorized' && (
              <label className="flex items-center gap-2 text-slate-700">
                <input type="checkbox" className="size-4 rounded border-slate-300" checked={sts.every((x) => x.remember)} onChange={(e) => setAll({ remember: e.target.checked })} />
                Remember for {g.merchant}
              </label>
            )}
            {canFor && (
              <label className="flex items-center gap-2 text-slate-600">
                For
                <Select
                  value={forUser}
                  onChange={(e) => setAll({ forUserId: e.target.value })}
                  aria-label={`For whom: ${g.merchant}`}
                  className={cx('!w-auto !py-1', forUser !== paidBy && '!bg-sky-50 !text-sky-800 ring-sky-300')}
                >
                  {members.map((u) => (
                    <option key={u.id} value={u.id}>
                      {name(u.id)}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            {category && category !== 'uncategorized' && subGroupOfUpi(category) && (
              <div className="basis-full" role="group" aria-label={`Subcategory for ${g.merchant}`}>
                <SubcategoryChips category={subGroupOfUpi(category)!} value={subcategory} onChange={(id) => setAll({ subcategoryId: id || undefined })} />
              </div>
            )}
            {category && (
              <Input
                value={sts[0].note}
                onChange={(e) => setAll({ note: e.target.value })}
                placeholder={upiNotePlaceholder(category)}
                aria-label={g.list.length > 1 ? `What were these ${g.list.length} payments for?` : 'What was this for?'}
                maxLength={120}
                className="!py-1.5"
              />
            )}
          </div>
        )}

        {g.list.length > 1 && (
          <>
            <button type="button" className="mt-2 text-xs font-medium text-brand-700" onClick={() => setExpanded((x) => toggle(x, g.merchant))} aria-expanded={expanded.has(g.merchant)}>
              {expanded.has(g.merchant) ? 'Hide the payments' : `See the ${g.list.length} payments`}
              {cats.size > 1 ? ' · different categories' : subs.size > 1 ? ' · different subcategories' : ''}
            </button>
            {expanded.has(g.merchant) && (
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-100">
                {g.list.map((r) => {
                  const rowPlan = state[r.key].category === 'uncategorized' ? null : subGroupOfUpi(state[r.key].category)
                  return (
                    <li key={r.key} className="flex flex-wrap items-center gap-2 px-2.5 py-2 text-sm">
                      <input
                        type="checkbox"
                        aria-label={`Save ${g.merchant} on ${formatDate(r.date)}`}
                        className="size-4 rounded border-slate-300 accent-brand-600"
                        checked={state[r.key].include}
                        onChange={(e) => set(r.key, { include: e.target.checked })}
                      />
                      <span className="flex-1 text-slate-600">{formatDate(r.date)}</span>
                      <AmountEdit row={r} st={state[r.key]} set={set} label={`${g.merchant} on ${formatDate(r.date)}`} className="font-medium text-slate-900" />
                      <CategorySelect
                        value={state[r.key].category}
                        onChange={(c) => set(r.key, { category: c, changed: true, ...(c !== state[r.key].category ? { subcategoryId: undefined } : {}) })}
                        compact
                        className="!w-36"
                      />
                      {rowPlan && (
                        <div className="basis-full pl-6" role="group" aria-label={`Subcategory for ${g.merchant} on ${formatDate(r.date)}`}>
                          <SubcategoryChips category={rowPlan} value={state[r.key].subcategoryId ?? ''} onChange={(id) => set(r.key, { subcategoryId: id || undefined })} />
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </li>
    )
  }

  return (
    <div data-testid="review-cards">
      <p className={cx('rounded-lg px-3 py-2 text-sm font-medium', left ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800')}>
        {left ? `${left} payment${left === 1 ? '' : 's'} still need${left === 1 ? 's' : ''} a category` : 'All sorted. Check the cards, then save.'}
      </p>
      {toSort.length > 0 && <ul className="mt-3 space-y-2.5">{toSort.map(card)}</ul>}

      {sorted.length > 0 && (
        <>
          <p className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-500">Recognised ({sorted.reduce((n, g) => n + g.list.length, 0)})</p>
          <ul className="mt-2 space-y-2">
            {sorted.map((g) => {
              if (open.has(g.merchant)) return card(g)
              const st = state[g.list[0].key]
              const included = g.list.some((r) => state[r.key].include)
              return (
                <li key={g.merchant} className={cx('flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5', !included && 'opacity-60')}>
                  <input
                    type="checkbox"
                    aria-label={`Save ${g.merchant}`}
                    className="size-4 shrink-0 rounded border-slate-300 accent-brand-600"
                    checked={included}
                    onChange={(e) => g.list.forEach((r) => set(r.key, { include: e.target.checked }))}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {g.merchant}
                      {g.list.length > 1 && <span className="font-normal text-slate-500"> ×{g.list.length}</span>}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {categoryEmoji[st.category]} {upiCategoryLabel[st.category]}
                      {shared && forOf(g.list[0].key) !== paidBy ? ` · for ${name(forOf(g.list[0].key))}` : ''}
                    </p>
                  </div>
                  <span className="tabular shrink-0 text-sm font-semibold text-slate-900">{money(g.list.reduce((n, r) => n + amountOf(r, state[r.key]), 0))}</span>
                  <Button size="sm" variant="ghost" onClick={() => setOpen((x) => toggle(x, g.merchant))} aria-label={`Change ${g.merchant}`}>
                    Change
                  </Button>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {(
        [
          ['Money received', received, ''],
          ['Already in the app', already, 'From an earlier import. Left unticked so they aren’t counted twice.'],
        ] as const
      ).map(([title, list, hint]) =>
        list.length > 0 && (
        <section key={title} aria-label={title}>
          <p className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-500">{title} ({list.length})</p>
          {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
          <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {list.map((r) => (
              <li key={r.key} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <input
                  type="checkbox"
                  aria-label={`Save ${r.merchantNormalised}`}
                  className="size-4 shrink-0 rounded border-slate-300 accent-brand-600"
                  checked={state[r.key].include}
                  onChange={(e) => set(r.key, { include: e.target.checked })}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">{r.merchantNormalised}</span>
                  <span className="block text-xs text-slate-500">{formatDate(r.date)}</span>
                </span>
                {r.duplicate ? (
                  <span className={cx('tabular font-semibold', r.direction === 'credit' ? 'text-emerald-700' : 'text-slate-900')}>
                    {r.direction === 'credit' ? '+' : ''}
                    {money(r.amount)}
                  </span>
                ) : (
                  <AmountEdit row={r} st={state[r.key]} set={set} label={`${r.merchantNormalised} on ${formatDate(r.date)}`} sign="+" className="font-semibold text-emerald-700" />
                )}
              </li>
            ))}
          </ul>
        </section>
        ),
      )}
    </div>
  )
}

export function ImportStatementModal({ onClose }: { onClose: () => void }) {
  const { raw, importUpiTransactions, rememberMerchant } = useStore()
  const members = useMembers()
  // Cards (the whole statement, grouped by merchant) or one payment at a time.
  const [reviewMode, setReviewMode] = useState<'cards' | 'steps'>('cards')
  const input = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [result, setResult] = useState<ParseResult | null>(null)
  const [recorded, setRecorded] = useState<Map<string, RecordedMatch>>(new Map())
  const [state, setState] = useState<Record<string, RowState>>({})
  const [paidBy, setPaidBy] = useState(raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sourceType, setSourceType] = useState<'csv' | 'pdf'>('csv')
  const [source, setSource] = useState<string>()
  // A password-protected PDF waiting for its password.
  const [locked, setLocked] = useState<{
    name: string
    bytes: ArrayBuffer
  } | null>(null)
  const [password, setPassword] = useState('')

  const show = (name: string, parsed: ParseResult, type: 'csv' | 'pdf') => {
    if (parsed.error) return setError(parsed.error)
    if (!parsed.rows.length) return setError('No transactions found in that file.')
    // Bills and subscriptions already marked paid: the same money on the statement is linked, not counted again.
    // SIP payments first: the instalment already recorded, or the one goal of that amount, when there's no doubt.
    // One that goes to savings isn't offered as a bill of the same amount (a ₹5,000 SIP isn't a ₹5,000 gym plan).
    const toSavings = suggestSavingsLinks(raw, parsed.rows.filter((r) => r.direction === 'debit' && !r.duplicate && r.suggestion.category === 'sip'))
    const found = recordedPaymentsFor(raw, parsed.rows.filter((r) => r.direction === 'debit' && !r.duplicate && !toSavings.has(r.key)))
    setFileName(name)
    setSourceType(type)
    setResult(parsed)
    setRecorded(found)
    setState(
      Object.fromEntries(
        parsed.rows.map((r) => {
          const paid = found.get(r.key)
          return [
            r.key,
            {
              include: !r.duplicate,
              category: paid && r.suggestion.category === 'uncategorized' ? 'bills' : r.suggestion.category,
              changed: false,
              remember: false,
              note: '',
              linkPaymentId: paid?.payment.id,
              savingsLink: toSavings.get(r.key),
            },
          ]
        }),
      ),
    )
  }

  const readPdf = async (name: string, bytes: ArrayBuffer, pdfPassword?: string) => {
    setBusy(true)
    setError('')
    try {
      const { readPdfLines, PdfPasswordError } = await import('../lib/pdfText')
      try {
        const lines = await readPdfLines(bytes, pdfPassword)
        if (!lines.length) return setError("This PDF has no readable text — it's probably a scanned or photographed statement. Download it again from the app or bank, or use a CSV export.")
        const parsed = parseStatementPdf(lines, raw.merchantMappings, raw.upiTransactions)
        setLocked(null)
        setPassword('')
        setSource(parsed.source)
        show(name, parsed, 'pdf')
      } catch (e) {
        if (!(e instanceof PdfPasswordError)) throw e
        setLocked({ name, bytes })
        if (e.incorrect) setError("That password didn't open the file. Try again.")
      }
    } catch {
      setError("Couldn't read that PDF. It may be damaged — try downloading the statement again.")
    } finally {
      setBusy(false)
    }
  }

  const pick = async (file: File) => {
    setError('')
    setLocked(null)
    if (file.size > 5 * 1024 * 1024) return setError('That file is over 5 MB. Export a shorter date range.')
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return readPdf(file.name, await file.arrayBuffer())
    if (!/\.(csv|txt)$/i.test(file.name)) return setError('Choose a PDF or CSV statement. If you have an Excel file, open it and "Save as" CSV.')
    show(file.name, parseStatementCsv(await file.text(), raw.merchantMappings, raw.upiTransactions), 'csv')
  }

  const rows = result?.rows ?? []
  const set = (key: string, patch: Partial<RowState>) => setState((s) => ({ ...s, [key]: { ...s[key], ...patch } }))
  const needsReview = (r: ParsedRow) => {
    const st = state[r.key]
    return st.include && r.direction === 'debit' && !st.linkPaymentId && (st.category === 'uncategorized' || (!st.changed && r.suggestion.reviewStatus === 'needs-review' && r.suggestion.source === 'unresolved'))
  }
  const included = rows.filter((r) => state[r.key]?.include)
  const counts = useMemo(
    () => ({
      duplicates: rows.filter((r) => r.duplicate).length,
      credits: rows.filter((r) => r.direction === 'credit').length,
      known: rows.filter((r) => r.suggestion.source === 'default-rule' || r.suggestion.source === 'user-mapping').length,
    }),
    [rows],
  )
  const reviewCount = rows.filter((r) => state[r.key] && needsReview(r)).length

  const shared = members.length > 1 && !isPrivate
  const forOf = (key: string) => state[key]?.forUserId ?? paidBy

  const save = () => {
    const toSave: UpiImportRow[] = included.map((r) => {
      const st = state[r.key]
      const payer = isPrivate ? raw.currentUserId : paidBy
      return {
        date: r.date,
        time: r.time,
        merchantRaw: r.merchantRaw,
        merchantNormalised: r.merchantNormalised,
        upiReference: r.upiReference,
        accountLabel: r.accountLabel,
        amount: amountOf(r, st),
        direction: r.direction,
        category: st.category,
        categorySource: st.changed || (st.linkPaymentId && r.suggestion.category === 'uncategorized') ? 'manual' : r.suggestion.source,
        categoryReason: st.changed ? undefined : r.suggestion.reason,
        reviewStatus: st.linkPaymentId ? 'confirmed' : savedStatus(r.direction, st.category),
        linkedPaymentId: st.linkPaymentId,
        savingsLink: st.category === 'sip' && !st.linkPaymentId ? st.savingsLink : undefined,
        subcategoryId: st.subcategoryId && st.category !== 'uncategorized' ? st.subcategoryId : undefined,
        sourceType,
        // Private payments are always the importer's own.
        paidByUserId: isPrivate ? raw.currentUserId : paidBy,
        isPrivate: isPrivate || undefined,
        note: st.note.trim() || undefined,
        // Settle up for a bill payment goes with the bill's own payment, not the UPI one.
        forUserId: shared && !st.linkPaymentId && st.forUserId && st.forUserId !== payer ? st.forUserId : undefined,
      }
    })
    importUpiTransactions(fileName, toSave)
    // Only merchants the user explicitly chose to remember become rules.
    const remembered = new Map<string, UpiCategory>()
    for (const r of included) if (state[r.key].remember && state[r.key].category !== 'uncategorized') remembered.set(r.merchantNormalised, state[r.key].category)
    remembered.forEach((category, key) => rememberMerchant(key, category))
    onClose()
  }

  if (!result)
    return (
      <Modal open onClose={onClose} title="Import UPI statement" description="Upload a PDF or CSV statement from your UPI app or bank. You'll review every row before anything is saved.">
        {locked ? (
          <form
            className="space-y-3 rounded-xl border border-slate-200 p-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (password) void readPdf(locked.name, locked.bytes, password)
            }}
          >
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 size-5 shrink-0 text-slate-400" />
              <div>
                <p className="font-medium text-slate-800">{locked.name} is password-protected</p>
                <p className="text-sm text-slate-500">
                  Banks often use part of your name, date of birth or customer ID — check the email the statement came with. The password is only used to open the file on this device.
                </p>
              </div>
            </div>
            <Field label="PDF password">
              <PasswordInput value={password} onChange={setPassword} autoComplete="off" autoFocus />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => (setLocked(null), setPassword(''), setError(''))}>
                Choose another file
              </Button>
              <Button type="submit" disabled={!password || busy}>
                {busy ? 'Opening…' : 'Open'}
              </Button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-6 py-10 text-center hover:border-brand-400 hover:bg-brand-50/40 disabled:opacity-60"
          >
            <FileSpreadsheet className="size-8 text-slate-400" />
            <span className="font-medium text-slate-800">{busy ? 'Reading statement…' : 'Choose a PDF or CSV file'}</span>
            <span className="text-sm text-slate-500">Google Pay, PhonePe, Paytm and most bank statements</span>
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept=".pdf,application/pdf,.csv,text/csv,.txt"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void pick(f)
          }}
        />
        <ErrorText>{error}</ErrorText>
        <ul className="mt-4 space-y-1.5 text-xs text-slate-500">
          <li>• PDFs are read on this device — the file isn't uploaded anywhere. Scanned or photographed statements can't be read.</li>
          <li>• CSV files need columns for date, description and amount (or debit & credit).</li>
          <li>• Payments you've already imported are spotted and left out.</li>
          <li>• Money received and transfers to yourself aren't counted as spending.</li>
        </ul>
      </Modal>
    )

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Review ${source ? `${source} statement` : fileName}`}
      description="Check the suggested categories, change any that are wrong, then save the rows you want to keep."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!included.length}>
            Save {included.length} payment{included.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        <Badge>{rows.length} rows</Badge>
        <Badge tone="emerald" icon={CheckCircle2}>
          {counts.known} recognised
        </Badge>
        {reviewCount > 0 && (
          <Badge tone="amber" icon={AlertTriangle}>
            {reviewCount} need a category
          </Badge>
        )}
        {counts.duplicates > 0 && (
          <Badge tone="slate" icon={Copy}>
            {counts.duplicates} already imported
          </Badge>
        )}
        {counts.credits > 0 && <Badge tone="sky">{counts.credits} money received (not spending)</Badge>}
        {result.skipped.length > 0 && <Badge tone="rose">{result.skipped.length} lines unreadable</Badge>}
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        {members.length > 1 && !isPrivate && (
          <Field label="Whose statement is this?" className="w-48">
            <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? 'Mine' : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <PrivateField checked={isPrivate} onChange={setIsPrivate} what="these payments" className="w-full sm:w-auto" />
      </div>

      {recorded.size > 0 && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3" role="region" aria-label="Already marked paid">
          <p className="text-sm font-medium text-slate-900">Already marked paid, so counted once</p>
          <p className="mt-0.5 text-xs text-slate-600">
            {recorded.size === 1 ? 'This payment is a bill' : `These ${recorded.size} payments are bills`} you already marked paid. Each is saved linked to that payment, so the money isn't counted twice. Untick one that isn't the same payment.
          </p>
          <ul className="mt-2 space-y-1.5">
            {rows
              .filter((r) => recorded.has(r.key))
              .map((r) => {
                const m = recorded.get(r.key)!
                const st = state[r.key]
                return (
                  <li key={r.key}>
                    <label className="flex items-start gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 rounded border-slate-300"
                        checked={!!st?.linkPaymentId}
                        onChange={(e) =>
                          set(r.key, e.target.checked
                            ? { linkPaymentId: m.payment.id, category: st.category === 'uncategorized' ? 'bills' : st.category }
                            : { linkPaymentId: undefined, category: st.changed ? st.category : r.suggestion.category })
                        }
                        aria-label={`${r.merchantNormalised} is the ${m.name} payment`}
                      />
                      <span>
                        <span className="tabular font-medium">{money(r.amount)}</span> to {r.merchantNormalised} on {formatDate(r.date)} is the <span className="font-medium">{m.name}</span> payment of {formatDate(m.payment.paidOn)}
                        <span className="block text-xs text-slate-500">{m.reasons.join(' · ')}</span>
                      </span>
                    </label>
                  </li>
                )
              })}
          </ul>
        </div>
      )}

      {raw.savingsGoals.length > 0 && rows.some((r) => state[r.key]?.include && state[r.key].category === 'sip' && !state[r.key].linkPaymentId && r.direction === 'debit' && !r.duplicate) && (
        <div className="mt-4 rounded-xl border border-lime-200 bg-lime-50/50 p-3" role="region" aria-label="Savings instalments">
          <p className="text-sm font-medium text-slate-900">Savings instalments</p>
          <p className="mt-0.5 text-xs text-slate-600">Pick the goal or SIP each payment went into. It counts once, as saved, and a new instalment is recorded on the goal when there isn’t one yet.</p>
          <ul className="mt-2 space-y-2">
            {rows
              .filter((r) => state[r.key]?.include && state[r.key].category === 'sip' && !state[r.key].linkPaymentId && r.direction === 'debit' && !r.duplicate)
              .map((r) => {
                const st = state[r.key]
                const { recorded: entries, goals } = savingsChoicesFor(raw, { date: r.date, amount: amountOf(r, st) })
                return (
                  <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="min-w-0 flex-1 text-slate-700">
                      <span className="tabular font-medium">{money(amountOf(r, st))}</span> to {r.merchantNormalised} on {formatDate(r.date)}
                    </span>
                    <Select
                      value={linkValue(st.savingsLink)}
                      onChange={(e) => set(r.key, { savingsLink: linkFrom(e.target.value) })}
                      aria-label={`Savings goal for ${r.merchantNormalised} on ${formatDate(r.date)}`}
                      className="!w-auto max-w-full !py-1 !text-xs"
                    >
                      <option value="">Not linked to a goal</option>
                      {entries.length > 0 && (
                        <optgroup label="Already recorded">
                          {entries.map(({ entry, goal }) => (
                            <option key={entry.id} value={`e:${entry.id}`}>
                              {goal.name} · {money(entry.amount)} on {formatDate(entry.date)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {goals.length > 0 && (
                        <optgroup label="Record as a new instalment">
                          {goals.map(({ goal }) => (
                            <option key={goal.id} value={`g:${goal.id}`}>
                              {goal.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </Select>
                  </li>
                )
              })}
          </ul>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 sm:max-w-sm" role="group" aria-label="How to review">
        {([['cards', 'All as cards'], ['steps', 'One at a time']] as const).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={reviewMode === mode}
            onClick={() => setReviewMode(mode)}
            className={cx('min-h-9 rounded-md text-sm font-medium transition', reviewMode === mode ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500')}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-3">
          {reviewMode === 'cards' ? (
            <ReviewCards rows={rows} state={state} set={set} needsReview={needsReview} members={members} shared={shared} paidBy={paidBy} forOf={forOf} />
          ) : (
            <ReviewOneByOne rows={rows} state={state} set={set} needsReview={needsReview} members={members} shared={shared} paidBy={paidBy} forOf={forOf} />
          )}
      </div>
      {result.skipped.length > 0 && (
        <details className="mt-3 text-xs text-slate-500">
          <summary className="cursor-pointer">Lines that couldn't be read ({result.skipped.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {result.skipped.slice(0, 20).map((s) => (
              <li key={s.line}>
                Line {s.line}: {s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Rows saved without a category stay in <strong>Needs review</strong> and don't count towards totals until you choose one.
        {shared && ' Payments set “For” someone else are added to Settle up.'}
      </p>
    </Modal>
  )
}

// ======================================================================== Manual entry

export function UpiEntryModal({ onClose }: { onClose: () => void }) {
  const { raw, today, addUpiTransaction, rememberMerchant } = useStore()
  const members = useMembers()
  const [date, setDate] = useState<ISODate>(today)
  const [merchant, setMerchant] = useState('')
  const [amount, setAmount] = useState<number | ''>('')
  const [direction, setDirection] = useState<'debit' | 'credit'>('debit')
  const [category, setCategory] = useState<UpiCategory | null>(null)
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [paidBy, setPaidBy] = useState(raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(false)
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState('')

  const key = merchant.trim() ? normaliseMerchant(merchant) : ''
  const suggestion = key ? categorise({ merchantNormalised: key, merchantRaw: merchant, direction }, raw.merchantMappings) : null
  const chosen = category ?? suggestion?.category ?? 'uncategorized'

  const submit = () => {
    if (!merchant.trim()) return setError('Enter who you paid.')
    if (amount === '' || amount <= 0) return setError('Enter the amount.')
    if (date > today) return setError("The date can't be in the future.")
    addUpiTransaction({
      date,
      merchantRaw: merchant.trim(),
      merchantNormalised: key,
      upiReference: reference.replace(/\D/g, '') || undefined,
      amount,
      direction,
      category: chosen,
      categorySource: category ? 'manual' : (suggestion?.source ?? 'unresolved'),
      categoryReason: category ? undefined : suggestion?.reason,
      reviewStatus: savedStatus(direction, chosen),
      sourceType: 'manual',
      paidByUserId: isPrivate ? raw.currentUserId : paidBy,
      isPrivate: isPrivate || undefined,
      note: note.trim() || undefined,
    })
    if (remember && category && category !== 'uncategorized') rememberMerchant(key, category)
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Add UPI payment"
      description="For a payment that isn't in an imported statement."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Save payment</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Paid to" className="sm:col-span-2" hint={suggestion && !category ? `Suggested: ${upiCategoryLabel[suggestion.category]} — ${suggestion.reason}` : undefined}>
          <Input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Sri Lakshmi Stores or swiggy@icici" autoFocus />
        </Field>
        <Field label="Amount">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="Date">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Category">
          <CategorySelect value={chosen} onChange={setCategory} />
        </Field>
        <Field label="Type">
          <Select value={direction} onChange={(e) => setDirection(e.target.value as 'debit' | 'credit')}>
            <option value="debit">Paid (expense)</option>
            <option value="credit">Received (not an expense)</option>
          </Select>
        </Field>
        {members.length > 1 && !isPrivate && (
          <Field label="Paid by">
            <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? 'You' : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="UPI reference (optional)">
          <Input value={reference} onChange={(e) => setReference(e.target.value)} inputMode="numeric" placeholder="12-digit UTR" />
        </Field>
        <Field
          label={chosen === 'uncategorized' ? 'What was this for?' : 'What was it for? (optional)'}
          className="sm:col-span-2"
          hint={chosen === 'uncategorized' ? 'No category yet — a short note helps you sort it later.' : undefined}
        >
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={chosen === 'uncategorized' ? 'e.g. Gift for Amma, school project material' : upiNoteExample(chosen) || undefined} maxLength={120} />
        </Field>
        <PrivateField checked={isPrivate} onChange={setIsPrivate} what="this payment" className="sm:col-span-2" />
        {category && category !== 'uncategorized' && key && (
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 rounded border-slate-300" />
            Always suggest {upiCategoryLabel[category]} for “{key}”
          </label>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

/** Small "Remember this merchant?" prompt shown after a category change in the list. */
export function RememberPrompt({ merchantKey, category, onDone }: { merchantKey: string; category: UpiCategory; onDone: () => void }) {
  const { rememberMerchant } = useStore()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-brand-100 bg-brand-50/60 px-5 py-2.5 text-sm">
      <span className="text-slate-700">
        Always suggest <strong>{upiCategoryLabel[category]}</strong> for <strong>{merchantKey}</strong>?
      </span>
      <span className="flex gap-2">
        <Button
          size="sm"
          onClick={() => {
            rememberMerchant(merchantKey, category)
            onDone()
          }}
        >
          Remember
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Just this once
        </Button>
      </span>
    </div>
  )
}
