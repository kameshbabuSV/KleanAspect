import { KeyRound, Send, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { cancelInvite, listLogins, removeLogin, type InviteSummary, type LoginSummary } from '../lib/households'
import { Badge, Button, Card, CardHeader, useConfirm } from './ui'
import { InviteModal } from './InviteModal'

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** Household → Logins (the admin, real sign-ins): who signs in to this household, open invites, and inviting more. */
export function LoginsCard() {
  const [logins, setLogins] = useState<LoginSummary[] | null>(null)
  const [invites, setInvites] = useState<InviteSummary[]>([])
  const [error, setError] = useState('')
  const [inviting, setInviting] = useState(false)
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(async () => {
    try {
      const r = await listLogins()
      setLogins(r.logins)
      setInvites(r.invites)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t load the logins.')
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading from the server is the point
    void load()
  }, [load])

  return (
    <Card>
      <CardHeader
        title="Logins"
        subtitle="Each person signs in with their own email"
        icon={KeyRound}
        action={
          <Button size="sm" variant="secondary" icon={Send} onClick={() => setInviting(true)}>
            Invite
          </Button>
        }
      />
      {error && <p className="px-5 pb-3 text-sm text-rose-700">{error}</p>}
      <ul className="divide-y divide-slate-100">
        {logins?.map((l) => (
          <li key={l.id ?? 'owner'} className="flex items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800">{l.email}</p>
              <p className="truncate text-xs text-slate-500">
                {[l.profileName ?? 'No profile yet', l.owner ? 'owner' : l.joinedAt ? `joined ${day(l.joinedAt)}` : null].filter(Boolean).join(' · ')}
              </p>
            </div>
            {l.owner ? (
              <Badge tone="blue">Owner</Badge>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                icon={Trash2}
                aria-label={`Remove ${l.email}`}
                onClick={() =>
                  confirm({
                    title: `Remove ${l.email}?`,
                    message: `They can no longer open this household. ${l.profileName ? `${l.profileName}'s profile and records stay.` : ''} You can invite them again later.`,
                    confirmLabel: 'Remove login',
                    onConfirm: async () => {
                      await removeLogin(l.id!)
                      await load()
                    },
                  })
                }
              >
                Remove
              </Button>
            )}
          </li>
        ))}
        {invites.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800">Invite{i.profileName ? ` for ${i.profileName}` : ''}</p>
              <p className="text-xs text-slate-500">Waiting · expires {day(i.expiresAt)}</p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              icon={X}
              onClick={() =>
                void cancelInvite(i.id)
                  .then(load)
                  .catch(() => undefined)
              }
            >
              Cancel
            </Button>
          </li>
        ))}
      </ul>
      <InviteModal
        open={inviting}
        onClose={() => {
          setInviting(false)
          void load()
        }}
      />
      {confirmDialog}
    </Card>
  )
}
