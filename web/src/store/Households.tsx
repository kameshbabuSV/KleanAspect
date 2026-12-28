import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { NOT_A_MEMBER_EVENT } from '../lib/api'
import { listHouseholds, pendingInvite, type HouseholdSummary } from '../lib/households'
import { useAuth } from './Auth'

interface Households {
  /** Households this login can open; empty in the demo or before they're known. */
  households: HouseholdSummary[]
  /** The one being looked at. */
  current?: HouseholdSummary
  switchTo(h: HouseholdSummary): void
  refresh(): Promise<void>
}

const HouseholdsContext = createContext<Households>({ households: [], switchTo: () => undefined, refresh: async () => undefined })

export const useHouseholds = () => useContext(HouseholdsContext)

/**
 * Knows which households this login is in and keeps the chosen one valid: a household it was removed from
 * falls back to its own, and a login that only joined someone else's opens that one (not an empty own one).
 * An invite opened before signing in is picked up here.
 */
export function HouseholdsProvider({ children }: { children: ReactNode }) {
  const { mode, userId, household, switchHousehold } = useAuth()
  const [households, setHouseholds] = useState<HouseholdSummary[] | null>(mode === 'mock' ? [] : null)

  const refresh = useCallback(async () => {
    if (mode === 'mock') return
    try {
      setHouseholds(await listHouseholds())
    } catch {
      setHouseholds((h) => h ?? []) // offline: carry on with what this device remembers
    }
  }, [mode])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading from the server is the point
    void refresh()
  }, [refresh, userId])

  // Removed from the household being looked at: back to this login's own.
  useEffect(() => {
    const onRemoved = () => {
      switchHousehold(null)
      void refresh()
    }
    window.addEventListener(NOT_A_MEMBER_EVENT, onRemoved)
    return () => window.removeEventListener(NOT_A_MEMBER_EVENT, onRemoved)
  }, [switchHousehold, refresh])

  // Keep the choice valid once the list is known.
  useEffect(() => {
    if (!households?.length) return
    const chosen = household ? households.find((h) => h.id === household && !h.own) : households.find((h) => h.own)
    if (chosen) return
    const fallback = households.find((h) => h.own) ?? households[0]
    switchHousehold(fallback.own ? null : fallback.id)
  }, [households, household, switchHousehold])

  const switchTo = useCallback((h: HouseholdSummary) => switchHousehold(h.own ? null : h.id), [switchHousehold])

  const token = pendingInvite.get()
  if (token) return <Navigate to={`/join/${token}`} replace />
  if (households === null) return null // a moment, so nobody lands in the wrong household first

  const current = household ? households.find((h) => h.id === household) : households.find((h) => h.own)
  return <HouseholdsContext.Provider value={{ households, current, switchTo, refresh }}>{children}</HouseholdsContext.Provider>
}
