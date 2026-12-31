import { CalendarPlus, Check, Copy, Link2Off, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { apiFetch } from '../lib/api'
import { useAuth } from '../store/Auth'
import { useStore } from '../store/AppStore'
import { Button, Card, CardHeader, Toggle } from './ui'

/**
 * A calendar that updates itself: a secret link Google Calendar, Apple Calendar or Outlook checks on their own.
 * The admin makes it; it's shown once (only a hash is kept), and making a new one turns the old one off.
 */
export function CalendarSubscribe() {
  const { mode } = useAuth()
  const { isAdmin } = useStore()
  const [active, setActive] = useState<boolean | null>(null)
  const [link, setLink] = useState<{ url: string; webcal: string } | null>(null)
  const [amounts, setAmounts] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const online = mode === 'supabase'

  useEffect(() => {
    if (!online) return
    apiFetch('/api/calendar/link')
      .then((r) => r.json())
      .then((b: { active: boolean }) => setActive(b.active))
      .catch(() => setActive(false))
  }, [online])

  const make = async () => {
    setBusy(true)
    setError('')
    try {
      const b = (await (await apiFetch('/api/calendar/link', { method: 'POST' })).json()) as { url: string; webcal: string }
      setLink(b)
      setActive(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make the link.')
    } finally {
      setBusy(false)
    }
  }
  const turnOff = async () => {
    setBusy(true)
    try {
      await apiFetch('/api/calendar/link', { method: 'DELETE' })
      setLink(null)
      setActive(false)
    } finally {
      setBusy(false)
    }
  }

  const withAmounts = (u: string) => (amounts ? `${u}?amounts=true` : u)
  const url = link ? withAmounts(link.url) : ''
  const webcal = link ? withAmounts(link.webcal) : ''
  const copy = async () => {
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Card>
      <CardHeader title="A calendar that updates itself" icon={CalendarPlus} />
      <div className="space-y-3 px-5 pb-4 text-sm text-slate-600">
        {!online ? (
          <p>Sign in with your account to get a link your device’s calendar keeps up to date by itself.</p>
        ) : link ? (
          <>
            <p>Add this link once. New bills, renewals and expiries show up by themselves; your calendar checks for changes a few times a day.</p>
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200">
              <code className="min-w-0 flex-1 truncate text-xs text-slate-700">{url}</code>
              <Button size="sm" variant="secondary" icon={copied ? Check : Copy} onClick={copy}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <Toggle checked={amounts} onChange={setAmounts} label="Show amounts in event titles" />
            <div className="flex flex-wrap gap-2">
              <a
                href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700"
              >
                Add to Google Calendar
              </a>
              <a href={webcal} className="inline-flex items-center rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
                Apple Calendar / Outlook
              </a>
            </div>
            <p className="text-xs text-slate-500">Keep the link to yourself: anyone with it can see the household’s due dates. It’s shown only now; private items are never in it.</p>
          </>
        ) : active ? (
          <>
            <p>The household has a calendar link. For safety it isn’t shown again.</p>
            {isAdmin ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={RefreshCw} onClick={make} disabled={busy}>
                  Make a new link
                </Button>
                <Button size="sm" variant="ghost" icon={Link2Off} onClick={turnOff} disabled={busy}>
                  Turn it off
                </Button>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Ask the admin to share it, or to make a new one.</p>
            )}
            {isAdmin && <p className="text-xs text-slate-500">A new link stops the old one: calendars using it stop updating.</p>}
          </>
        ) : isAdmin ? (
          <>
            <p>Get a link to add to Google Calendar, Apple Calendar or Outlook once. It keeps itself up to date: no more downloading files.</p>
            <Button size="sm" icon={CalendarPlus} onClick={make} disabled={busy || active === null}>
              Get the calendar link
            </Button>
          </>
        ) : (
          <p>The admin can make a link that keeps your device’s calendar up to date by itself.</p>
        )}
        {error && <p className="text-xs text-rose-600">{error}</p>}
      </div>
    </Card>
  )
}
