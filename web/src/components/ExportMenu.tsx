import { ChevronDown, Download } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { formatMonth } from '../lib/dates'
import { exportingMonth, exportMonths } from '../lib/export'
import { useStore } from '../store/AppStore'
import { Button, Select } from './ui'

export interface ExportOption {
  label: string
  /** e.g. "12 rows": shown for all months only, as a month's count would differ. */
  hint?: string
  /** A list without dates (bills, vehicles…): a month doesn't narrow it. */
  whole?: boolean
  run: () => void
}

/**
 * "Export" button: a small menu of Excel exports, with the month to export first (all months by default).
 * Lists with dates keep that month's rows; lists without go out whole. `byMonth={false}`: no month to choose
 * (the export has dates of its own), and a single option downloads straight away.
 */
export function ExportMenu({ options, label = 'Export', byMonth = true }: { options: ExportOption[]; label?: string; byMonth?: boolean }) {
  const { data, today } = useStore()
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const months = useMemo(() => (byMonth ? exportMonths(data, today) : []), [byMonth, data, today])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!byMonth && options.length === 1)
    return (
      <Button variant="secondary" icon={Download} onClick={options[0].run}>
        {label}
      </Button>
    )

  return (
    <div ref={box} className="relative">
      <Button variant="secondary" icon={Download} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {label}
        <ChevronDown className="-mr-1 size-4 opacity-60" />
      </Button>
      {open && (
        <div role="menu" className="absolute left-0 z-30 mt-1.5 w-64 sm:left-auto sm:right-0 rounded-lg bg-white p-1 shadow-lg ring-1 ring-slate-200">
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">Download as Excel</p>
          {byMonth && (
            <div className="px-2.5 pb-1.5">
              <Select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month to export" className="!py-1.5 !text-sm">
                <option value="">All months</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {formatMonth(`${m}-01`)}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {options.map((o) => (
            <button
              key={o.label}
              type="button"
              role="menuitem"
              onClick={() => {
                exportingMonth(month || undefined, o.run)
                setOpen(false)
              }}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
            >
              {o.label}
              {month && o.whole ? <span className="text-xs text-slate-400">whole list</span> : !month && o.hint && <span className="text-xs text-slate-400">{o.hint}</span>}
            </button>
          ))}
          {month && options.some((o) => o.whole) && <p className="px-2.5 pb-1.5 pt-1 text-[11px] text-slate-400">Lists without dates, like bills and vehicles, come whole.</p>}
        </div>
      )}
    </div>
  )
}
