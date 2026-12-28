import { Home, LogIn, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '../components/ui'
import { ApiError } from '../lib/api'
import { joinHousehold, listHouseholds, pendingInvite, previewInvite, type HouseholdSummary, type InvitePreview } from '../lib/households'
import { useAuth } from '../store/Auth'
import { AuthShell, FormError } from './auth/AuthShell'

/**
 * The invite link: /join/<token>. Says who it's from, gets the person signed in (or signed up) with their own
 * email, and joins them to the household. The profile made for them is then waiting on the profile screen.
 */
export function Join() {
  const { token = '' } = useParams()
  const { mode, ready, session, needsPassword, switchHousehold } = useAuth()
  const navigate = useNavigate()
  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [error, setError] = useState('')
  const [mine, setMine] = useState<HouseholdSummary[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (mode === 'mock') return
    previewInvite(token).then(setPreview, (e: unknown) => {
      // Already used by this login (it opened its own link again after joining): joining below just goes there.
      setError(e instanceof Error ? e.message : 'This invite link isn’t valid.')
      pendingInvite.clear()
    })
  }, [mode, token])

  useEffect(() => {
    if (session && mode === 'supabase') listHouseholds().then(setMine, () => setMine([]))
  }, [session, mode])

  const join = async () => {
    setBusy(true)
    setError('')
    try {
      const joined = await joinHousehold(token)
      pendingInvite.clear()
      switchHousehold(joined.householdId)
      navigate('/', { replace: true })
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'own-household' || e.code?.startsWith('invite-'))) pendingInvite.clear()
      setError(e instanceof Error ? e.message : 'Couldn’t join. Try again.')
      setBusy(false)
    }
  }

  if (mode === 'mock')
    return (
      <AuthShell title="Invites need a real sign-in" subtitle="The demo keeps everything in this browser, so it can't share a household.">
        <Link to="/login" className="font-medium text-brand-600">
          Back to sign in
        </Link>
      </AuthShell>
    )
  if (!ready) return null

  const title = preview ? `Join ${preview.householdName}` : error ? 'This invite can’t be used' : 'Opening the invite…'
  const subtitle = preview
    ? `${preview.invitedBy} invited you${preview.profileName ? ` as ${preview.profileName}` : ''} to share bills, subscriptions and settle-up on KleanAspect.`
    : undefined
  const ownWithData = mine.find((h) => h.own && h.configured)

  return (
    <AuthShell title={title} subtitle={subtitle}>
      <div className="space-y-5">
        <FormError>{error}</FormError>
        {preview && !session && (
          <>
            <p className="text-sm text-slate-600">Sign in with your own email. If you're new to KleanAspect, create an account first; you'll come back here after.</p>
            <div className="flex flex-col gap-3">
              <Button icon={UserPlus} className="w-full" onClick={() => (pendingInvite.set(token), navigate('/signup'))}>
                Create an account
              </Button>
              <Button variant="secondary" icon={LogIn} className="w-full" onClick={() => (pendingInvite.set(token), navigate('/login'))}>
                I already have an account
              </Button>
            </div>
          </>
        )}
        {session && needsPassword && (
          <Link to="/signup" className="font-medium text-brand-600">
            Finish creating your account first
          </Link>
        )}
        {preview && session && !needsPassword && (
          <>
            <p className="text-sm text-slate-600">
              You're signed in as <span className="font-medium text-slate-800">{session.email}</span>.
            </p>
            {ownWithData && (
              <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">
                <Home className="mr-1 inline size-4 align-text-bottom" />
                You keep <span className="font-medium">{ownWithData.name}</span> as it is. After joining, switch between the two from the menu.
              </p>
            )}
            <Button icon={Home} className="w-full" disabled={busy} onClick={() => void join()}>
              {busy ? 'Joining…' : `Join ${preview.householdName}`}
            </Button>
            <Link to="/" onClick={() => pendingInvite.clear()} className="block text-center text-sm text-slate-500 hover:text-slate-700">
              Not now
            </Link>
          </>
        )}
        {!preview && error && session && (
          <Link to="/" onClick={() => pendingInvite.clear()} className="font-medium text-brand-600">
            Go to my household
          </Link>
        )}
      </div>
    </AuthShell>
  )
}
