import { createMockData } from '../data/mock'
import { cacheKey } from '../store/profiles'
import type { AppData, Id, ISODate } from '../types'

// The login app-store reviewers get (Google Play "App access"). It never reaches Supabase or the API:
// it opens the demo household in this browser only, with profiles User A (admin) and User B, PIN 1234.
// Signing in always starts from fresh sample data, and logging out wipes it.
// The email and password only unlock this offline sample, so they are fine to ship in the app.

export const REVIEWER = {
  email: 'kleanaspectreviewer@gmail.com',
  password: 'kleanaspect-reviewer@123',
  accountId: 'a_reviewer',
  pin: '1234',
} as const

export const isReviewerSignIn = (email: string, password: string) => email.trim().toLowerCase() === REVIEWER.email && password === REVIEWER.password

/** The demo household with its two people renamed to User A and User B, each with the given PIN hash. */
export function reviewerData(today: ISODate, pinHashes: Record<Id, string>): AppData {
  const text = JSON.stringify(createMockData(today))
    .replaceAll('kamesh@example.com', REVIEWER.email)
    .replaceAll('lekhaa@example.com', 'user.b@example.com')
    .replaceAll('Kamesh', 'User A')
    .replaceAll('Lekhaa', 'User B')
  const data = JSON.parse(text) as AppData
  return { ...data, users: data.users.map((u) => (pinHashes[u.id] ? { ...u, hasPin: true, pinHash: pinHashes[u.id] } : u)) }
}

/** Everything the reviewer login left in this browser: its data, open profile, settings per profile. */
export function wipeReviewer() {
  for (const store of [localStorage, sessionStorage])
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i)
      if (key?.includes(REVIEWER.accountId)) store.removeItem(key)
    }
}

/** Fresh sample data for a new reviewer sign-in. */
export function startReviewer(today: ISODate, pinHashes: Record<Id, string>) {
  wipeReviewer()
  localStorage.setItem(cacheKey(REVIEWER.accountId), JSON.stringify(reviewerData(today, pinHashes)))
}
