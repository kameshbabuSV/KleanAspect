// Cloudflare Turnstile: proves a person (not a bot) is signing in, signing up or asking for a code.
// Supabase checks the token when "CAPTCHA protection" is on in its dashboard, with the matching secret key.
// Without VITE_TURNSTILE_SITE_KEY nothing changes, so the app can ship before CAPTCHA is switched on.
//   VITE_TURNSTILE_SITE_KEY=0x4AAAA... (public; the secret key goes only into Supabase)

const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined

export const captchaEnabled = !!siteKey

interface Turnstile {
  render(el: HTMLElement, options: Record<string, unknown>): string
  remove(id: string): void
}
declare global {
  interface Window {
    turnstile?: Turnstile
  }
}

let script: Promise<Turnstile> | null = null

function load(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  script ??= new Promise<Turnstile>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not load')))
    s.onerror = () => {
      script = null // try again next time
      reject(new Error('Turnstile did not load'))
    }
    document.head.appendChild(s)
  })
  return script
}

export const captchaFailed = 'We couldn’t check that you’re not a robot. Check your connection and try again.'

/**
 * A fresh, single-use token. Usually nobody sees anything; if Cloudflare wants a person to confirm,
 * a small check box appears at the bottom of the screen until they tick it.
 */
export async function captchaToken(): Promise<string> {
  const turnstile = await load()
  return new Promise<string>((resolve, reject) => {
    const box = document.createElement('div')
    box.setAttribute('data-captcha', '')
    box.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647'
    document.body.appendChild(box)
    let id = ''
    let finished = false
    const finish = (token?: string) => {
      if (finished) return
      finished = true
      window.clearTimeout(timer)
      try {
        if (id) turnstile.remove(id)
      } catch {
        // already gone
      }
      box.remove()
      if (token) resolve(token)
      else reject(new Error(captchaFailed))
    }
    const timer = window.setTimeout(() => finish(), 120_000)
    id = turnstile.render(box, {
      sitekey: siteKey,
      appearance: 'interaction-only',
      callback: (token: string) => finish(token),
      'error-callback': () => finish(),
      'expired-callback': () => finish(),
      'timeout-callback': () => finish(),
    })
  })
}

/** Extra options for a Supabase call: a token when CAPTCHA is on, nothing otherwise. */
export async function captchaOptions(): Promise<{ captchaToken?: string }> {
  return captchaEnabled ? { captchaToken: await captchaToken() } : {}
}
