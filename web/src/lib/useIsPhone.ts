import { useSyncExternalStore } from 'react'

const phoneQuery = '(max-width: 639px)'

/** True on phone-width screens (below Tailwind's `sm`), for lists that show less there. */
export function useIsPhone() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia?.(phoneQuery)
      mq?.addEventListener('change', onChange)
      return () => mq?.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(phoneQuery).matches ?? false,
  )
}
