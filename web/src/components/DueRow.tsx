import { Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatWeekday, relativeDay } from '../lib/dates'
import { money } from '../lib/format'
import type { DueItem, ModuleKey } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import { Avatar, cx, ModuleBadge, moduleMeta } from './ui'

const verbs: Record<ModuleKey, [you: string, other: string]> = {
  bills: ['You pay', 'pays'],
  subscriptions: ['You pay', 'pays'],
  savings: ['You save', 'saves'],
  vehicles: ['You handle', 'handles'],
  documents: ['You renew', 'renews'],
  reminders: ['You', ''],
}

/** "You pay" / "Lekhaa pays" — shown when the login has more than one profile, so it's clear whose job it is. */
export function ResponsibilityTag({ item }: { item: DueItem }) {
  const { raw } = useStore()
  if (raw.users.length < 2 || !item.responsibleUserId) return null
  const isMe = item.responsibleUserId === raw.currentUserId
  const user = raw.users.find((u) => u.id === item.responsibleUserId)
  const [you, other] = verbs[item.module]
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 pl-0.5 pr-2 text-xs font-medium ring-1 ring-inset',
        isMe ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'bg-slate-50 text-slate-600 ring-slate-200',
      )}
      title={`${isMe ? 'You are' : `${user?.name} is`} responsible`}
    >
      <Avatar userId={item.responsibleUserId} size="xs" />
      {isMe ? you : `${user?.name.split(' ')[0]} ${other}`}
    </span>
  )
}

/**
 * One item in a cross-module list (dashboard, overdue alerts, reminders, calendar).
 * Phones: a small card. The title gets the full width, the date and details sit under it, and the amount
 * and actions get their own line at the bottom, so nothing squeezes the title. Wider screens: one line.
 */
export function DueRow({ item, actions, showDate = true, highlight }: { item: DueItem; actions?: ReactNode; showDate?: boolean; highlight?: boolean }) {
  const { today } = useStore()
  const overdue = !item.done && item.dueDate < today
  const Icon = moduleMeta[item.module].icon
  const amount = item.amount !== undefined && (
    <span className={cx('tabular shrink-0 text-base font-semibold sm:w-24 sm:text-right sm:text-sm', overdue ? 'text-rose-600' : 'text-slate-900')}>{money(item.amount)}</span>
  )
  return (
    <div
      data-testid="due-row"
      className={cx(
        'relative grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:items-center sm:px-5',
        highlight && 'bg-amber-50/40',
      )}
    >
      {/* Overdue: a red edge, so the row's colour still says which module it is. */}
      {overdue && <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-rose-500" aria-hidden />}
      <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-lg', moduleMeta[item.module].tile)} title={moduleMeta[item.module].label}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link to={item.href} className="font-medium break-words text-slate-900 hover:text-brand-700 sm:truncate">
            {item.title}
          </Link>
          {highlight && <Star className="size-3.5 fill-amber-400 text-amber-400" aria-label="Above your important threshold" />}
          {/* On a phone the coloured icon already says what it is. */}
          <ModuleBadge module={item.module} className="max-sm:hidden" />
          <ResponsibilityTag item={item} />
        </div>
        <p className="mt-0.5 text-xs text-slate-500 max-sm:line-clamp-2 sm:truncate">
          {showDate && (
            <span className={cx('font-medium', overdue ? 'text-rose-600' : item.dueDate === today ? 'text-orange-600' : 'text-slate-600')}>
              {overdue ? `Overdue · ${relativeDay(item.dueDate, today)}` : `${relativeDay(item.dueDate, today)} · ${formatWeekday(item.dueDate)}`}
            </span>
          )}
          {showDate && item.subtitle && ' · '}
          {item.subtitle}
        </p>
      </div>
      {/* Phones: amount and actions on their own line under the text. Wider screens: their own columns. */}
      {(amount || actions) && (
        <div className="col-start-2 mt-2 flex min-h-8 items-center justify-between gap-2 sm:contents">
          {amount || <span className="sm:hidden" />}
          {actions && <div className="flex shrink-0 items-center justify-end gap-1 sm:col-start-4">{actions}</div>}
        </div>
      )}
    </div>
  )
}
