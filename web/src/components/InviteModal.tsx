import { RelationshipPicker } from './RelationshipPicker'
import { Check, Copy, MessageCircle, QrCode, Share2, Smartphone, UserPlus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { newId } from '../lib/format'
import { createInvite, createInvitedProfile, inviteLink, inviteMessage, type CreatedInvite } from '../lib/households'
import { useStore } from '../store/AppStore'
import { Button, Field, Input, Modal } from './ui'

/**
 * Invite someone to join from their own device. Makes a profile for them (no PIN until they claim it) and a
 * single-use link that lasts 48 hours, then offers WhatsApp, the phone's share sheet, copy and a QR code.
 * With `profile`, sends a fresh link for someone already invited (the old link stops working).
 */
export function InviteModal({ open, onClose, profile }: { open: boolean; onClose: () => void; profile?: { id: string; name: string } }) {
  const { sync } = useStore()
  const [name, setName] = useState('')
  const [relationship, setRelationship] = useState('')
  const [invite, setInvite] = useState<CreatedInvite | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const make = async (forProfile?: { id: string; name: string }, ownProfile = false) => {
    setBusy(true)
    setError('')
    try {
      let target = forProfile
      if (!target && !ownProfile) {
        const trimmed = name.trim()
        if (!trimmed) {
          setBusy(false)
          return setError('Enter their name.')
        }
        target = await createInvitedProfile({ id: newId('u'), name: trimmed, relationship: relationship.trim() || undefined })
      }
      setInvite(await createInvite(target?.id))
      sync.retry() // the new profile shows in Members straight away
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t make the invite. Try again.')
    }
    setBusy(false)
  }

  const close = () => {
    setInvite(null)
    setName('')
    setRelationship('')
    setError('')
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={invite ? `Send the link${invite.profileName ? ` to ${invite.profileName}` : ''}` : profile ? `New link for ${profile.name}` : 'Invite from their own device'}
      description={
        invite
          ? `It works once, until ${new Date(invite.expiresAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. Send it only to them.`
          : 'They sign in with their own email and choose their own PIN. You can add bills for them right away.'
      }
    >
      {invite ? (
        <ShareInvite invite={invite} />
      ) : profile ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">A new link replaces any earlier one for {profile.name}; the old link stops working.</p>
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <Button icon={UserPlus} disabled={busy} onClick={() => void make(profile)}>
            {busy ? 'Making the link…' : 'Make a new link'}
          </Button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            void make()
          }}
        >
          <Field label="Their name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Meera" autoFocus />
          </Field>
          <Field label="Relationship (optional)">
            <RelationshipPicker value={relationship} onChange={setRelationship} optional />
          </Field>
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => void make(undefined, true)} disabled={busy} className="text-sm font-medium text-slate-500 hover:text-slate-800">
              Or let them make their own profile
            </button>
            <Button type="submit" icon={UserPlus} disabled={busy}>
              {busy ? 'Making the link…' : 'Make invite link'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}

function ShareInvite({ invite }: { invite: CreatedInvite }) {
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState<string | null>(null)
  const link = inviteLink(invite.token)
  const message = inviteMessage(invite)
  const canShare = typeof navigator.share === 'function'

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copy this link:', link)
    }
  }

  const showQr = async () => {
    if (qr) return setQr(null)
    const { renderSVG } = await import('uqr') // only loaded when someone asks for it
    setQr(renderSVG(link, { border: 2 }))
  }

  return (
    <div className="space-y-4">
      <p className="whitespace-pre-line rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{message}</p>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noreferrer"
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#25D366] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1ebe5b]"
      >
        <MessageCircle className="size-4" /> Send on WhatsApp
      </a>
      <div className="grid grid-cols-3 gap-2">
        {canShare ? (
          <Button variant="secondary" icon={Share2} onClick={() => void navigator.share({ title: 'Join on KleanAspect', text: message }).catch(() => undefined)}>
            Share…
          </Button>
        ) : (
          <span />
        )}
        <Button variant="secondary" icon={copied ? Check : Copy} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy link'}
        </Button>
        <Button variant="secondary" icon={QrCode} onClick={() => void showQr()}>
          {qr ? 'Hide QR' : 'QR code'}
        </Button>
      </div>
      {qr && (
        <div className="flex flex-col items-center gap-2">
          {/* uqr makes a plain SVG of black and white squares from the link; nothing else goes in it. */}
          <div className="size-56 rounded-lg bg-white p-2 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Smartphone className="size-3.5" /> They scan it with their phone camera.
          </p>
        </div>
      )}
    </div>
  )
}
