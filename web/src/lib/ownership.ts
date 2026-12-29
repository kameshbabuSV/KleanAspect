import type { AppData, Id } from '../types'

/**
 * Who may delete a bill, subscription, vehicle or goal, or hand it to someone else: its owner, or the
 * household's admin (for any shared one; nobody else ever sees a private one). The server checks the same.
 */
export const canManage = (ownerUserId: Id | undefined, me: Id, isAdmin: boolean) => ownerUserId === me || isAdmin

/** "Lekhaa's" for someone else's item, so the admin's confirmation says whose it is. Null for your own. */
export function ownerOf(data: Pick<AppData, 'users' | 'currentUserId'>, ownerUserId: Id | undefined): string | null {
  if (ownerUserId === data.currentUserId) return null
  const name = data.users.find((u) => u.id === ownerUserId)?.name.split(' ')[0]
  return name ? `${name}’s` : 'someone else’s'
}
