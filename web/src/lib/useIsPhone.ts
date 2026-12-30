import { useSyncExternalStore } from 'react'

/** Whether a CSS media query matches, kept up to date as the window resizes. */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia?.(query)
      mq?.addEventListener('change', onChange)
      return () => mq?.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(query).matches ?? false,
  )
}

/** True on phone-width screens (below Tailwind's `sm`), for lists that show less there. */
export const useIsPhone = () => useMediaQuery('(max-width: 639px)')
