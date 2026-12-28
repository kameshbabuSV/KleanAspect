import { API_URL, ApiError, apiFetch } from './api'
import type { Id } from '../types'

// Several logins in one household (real sign-ins only). The admin invites someone with a single-use link;
// they sign in with their own email, join, and claim the profile made for them. A login can be in several
// households (its own plus ones it joined) and switches between them.

export interface HouseholdSummary {
  id: string
  name: string
  /** The login made it (false: joined with an invite). */
  own: boolean
  configured: boolean
}

export interface LoginSummary {
  /** Membership id; null for the owner, who can't be removed. */
  id: string | null
  email: string
  profileId?: string | null
  profileName?: string | null
  owner: boolean
  joinedAt?: string | null
}

export interface InviteSummary {
  id: string
  profileId?: string | null
  profileName?: string | null
  createdAt: string
  expiresAt: string
}

export interface CreatedInvite {
  id: string
  token: string
  expiresAt: string
  profileName?: string | null
  invitedBy: string
  householdName: string
}

export interface InvitePreview {
  householdName: string
  invitedBy: string
  profileName?: string | null
  expiresAt: string
}

export interface JoinResult {
  householdId: string
  householdName: string
  profileId?: string | null
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init)
  return (res.status === 204 ? undefined : await res.json()) as T
}
const post = (body: unknown = {}): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const listHouseholds = () => json<HouseholdSummary[]>('/api/households')
export const leaveHousehold = (id: string) => json<void>(`/api/households/${id}/leave`, post())
export const listLogins = () => json<{ logins: LoginSummary[]; invites: InviteSummary[] }>('/api/household/logins')
export const removeLogin = (id: string) => json<void>(`/api/household/logins/${id}`, { method: 'DELETE' })
export const createInvite = (profileId?: Id) => json<CreatedInvite>('/api/household/invites', post({ profileId }))
export const cancelInvite = (id: string) => json<void>(`/api/household/invites/${id}`, { method: 'DELETE' })
export const joinHousehold = (token: string) => json<JoinResult>(`/api/join/${encodeURIComponent(token)}`, post())
/** A profile for someone who'll join from their own phone: no PIN until they claim it. */
export const createInvitedProfile = (input: { id: Id; name: string; color?: string; avatar?: string; relationship?: string }) =>
  json<{ id: Id; name: string }>('/api/profiles/invited', post(input))

/** Who an invite is from. Works before signing in (no token needed). */
export async function previewInvite(token: string): Promise<InvitePreview> {
  let res: Response
  try {
    res = await fetch(`${API_URL}/api/join/${encodeURIComponent(token)}`)
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0)
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
    throw new ApiError(body.error ?? 'This invite link isn’t valid.', res.status, body.code)
  }
  return (await res.json()) as InvitePreview
}

/** The link to send. */
export const inviteLink = (token: string) => `${window.location.origin}/join/${token}`

/** The message that goes with the link (WhatsApp, the share sheet). */
export function inviteMessage(invite: CreatedInvite): string {
  const until = new Date(invite.expiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  return `${invite.invitedBy} invited you to join "${invite.householdName}" on KleanAspect, to share bills, subscriptions and settle-up.\nJoin here (works once, until ${until}): ${inviteLink(invite.token)}`
}

// ---- Remembered on this device

const PENDING_KEY = 'life-maintenance:pending-invite'
/** An invite opened before signing in: picked up again after sign-in or sign-up. */
export const pendingInvite = {
  get: () => localStorage.getItem(PENDING_KEY),
  set: (token: string) => localStorage.setItem(PENDING_KEY, token),
  clear: () => localStorage.removeItem(PENDING_KEY),
}

const chosenKey = (userId: Id) => `life-maintenance:household:${userId}`
/** The household this login last looked at on this device, when it isn't its own. */
export const chosenHousehold = {
  get: (userId: Id) => localStorage.getItem(chosenKey(userId)),
  set: (userId: Id, id: string | null) => (id ? localStorage.setItem(chosenKey(userId), id) : localStorage.removeItem(chosenKey(userId))),
}
