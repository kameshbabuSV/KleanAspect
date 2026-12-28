import { supabase } from './supabase'

// The C# API. Locally it runs on :5207; on the phone the same address works through
// `adb reverse tcp:5207 tcp:5207`. Override with VITE_API_URL for a hosted API.
export const API_URL = ((import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:5207').replace(/\/$/, '')

/** True when the app can talk to the API (it needs a Supabase sign-in for the token). */
export const apiAvailable = !!supabase

export class ApiError extends Error {
  status: number
  /** The API's machine-readable reason, e.g. "wrong-pin" or "profile-required". */
  code?: string
  /** Extra facts that go with the code, e.g. { attemptsLeft: 3 }. */
  detail?: Record<string, unknown>
  constructor(message: string, status: number, code?: string, detail?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.detail = detail
  }
}

// The profile opened on this device (after its PIN). Sent with every request; the API only
// returns data, and only accepts changes, for an opened profile.
let profileToken: string | null = null
export function setProfileToken(token: string | null) {
  profileToken = token
}

// The household this device is looking at, when it isn't the login's own (one it joined with an
// invite). Sent as X-Household; the server checks the login is still a member.
let householdId: string | null = null
export function setHouseholdHeader(id: string | null) {
  householdId = id
}

/** Fired when the server says this login was removed from the household it's looking at. */
export const NOT_A_MEMBER_EVENT = 'kleanaspect:not-a-member'

/** fetch() against the API with the signed-in user's Supabase token attached. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!supabase) throw new ApiError('Sign in with Supabase to use this feature.', 0)
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new ApiError('You are signed out. Sign in again.', 401)
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)
  if (profileToken) headers.set('X-Profile-Token', profileToken)
  if (householdId) headers.set('X-Household', householdId)
  let res: Response
  try {
    res = await fetch(API_URL + path, { ...init, headers })
  } catch {
    throw new ApiError("Can't reach the server. Check that the API is running.", 0)
  }
  if (!res.ok) {
    let message = `Request failed (${res.status}).`
    let code: string | undefined
    let detail: Record<string, unknown> | undefined
    try {
      const body = (await res.json()) as { error?: string; code?: string; detail?: unknown; title?: string }
      code = body.code
      if (body.detail && typeof body.detail === 'object') detail = body.detail as Record<string, unknown>
      message = body.error ?? (typeof body.detail === 'string' ? body.detail : undefined) ?? body.title ?? message
    } catch {
      // not JSON
    }
    if (code === 'not-a-member') window.dispatchEvent(new Event(NOT_A_MEMBER_EVENT))
    throw new ApiError(message, res.status, code, detail)
  }
  return res
}
