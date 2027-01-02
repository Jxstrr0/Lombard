/**
 * Anonymous play counts (1.10.0.0, Kelbo, 11 Dec 2026: PostHog play counts in every
 * Longlight game, the way Prairie Engine Works does it).
 *
 * Short anonymous notes about how the game is played go to PostHog (the studio's
 * analytics service, stored in the United States) in its cookieless mode: nothing is
 * stored on the phone for it, no id is made here, and PostHog throws the IP address
 * away and tells visits apart with a code that changes every day. There is no SDK:
 * each batch of notes is one small POST this file builds itself, so what leaves the
 * phone is exactly what is written here. No screen recordings, no autocapture, no
 * person profiles.
 *
 * Notes (hooked in src/main.ts): `$pageview`, `game_ready {load_s}`, `game_started
 * {how, first}`, `day_closed {day, in_profit}`, `career_ended {how}`, `support_tapped
 * {from}` and `$pageleave`, each with the version, seconds played and the base facts
 * below. `day_closed`, `career_ended` and `$pageleave` also say how smoothly the shop
 * ran (`fps`: "smooth", "okay" or "slow", render/pace.ts) and the graphics tier
 * (`tier`: "low", "mid" or "high"). cleanProps lets through numbers, true or false and
 * short plain words only: never a save, a backup or cloud code, the shop's name or
 * anything typed, and never an id.
 *
 * On only at lombard.longlight.games (off on a local copy, a preview, itch.io), and off
 * when the player switches Settings › Help and about › Play counts to Off. That choice
 * lives in `lombard.analytics` on this phone ("off" only; nothing is stored while on).
 * Like `lombard.cloud` it is not a save: careers live in IndexedDB and save codes,
 * backups and the cloud copy are built from the career alone, so it never rides along.
 *
 * The studio's privacy page (https://longlight.games/privacy.html) says all of this in
 * plain words: keep the two in step.
 */

/** PostHog's public project token: it can only send notes, never read them. */
const TOKEN = 'phc_pu8YscfDveLzvjrL9YFFZUVsnMKpKj5unJZwBQKvpbAP'
const URL_IN = 'https://us.i.posthog.com/i/v0/e/'
/** The one address the notes are sent from. */
export const ANALYTICS_HOST = 'lombard.longlight.games'
/** "off" when the player switched play counts off; removed when switched back on. Device only, never in a save. */
export const ANALYTICS_KEY = 'lombard.analytics'
export const PRIVACY_URL = 'https://longlight.games/privacy.html'
/** Notes go out together 1.5 s after the first; at most 400 a visit, so a loop can't flood the free plan. */
const WAIT_MS = 1500
const MAX_NOTES = 400
const ITCH = /(^|\.)(itch\.zone|itch\.io|hwcdn\.net)$/

export type Props = Record<string, number | boolean | string>

/** True on itch.io's hosts (the game is not listed there today, but a copy may be). */
export function onItch(host: string): boolean {
  return ITCH.test(host)
}

/** Only plain facts leave: a finite number, true or false, or a short word of letters, digits, spaces and . : + - _ */
export function cleanProps(p: unknown): Props {
  const o: Props = {}
  if (!p || typeof p !== 'object') return o
  for (const [k, v] of Object.entries(p as Record<string, unknown>)) {
    if (!/^[a-z_]{1,24}$/.test(k)) continue
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) o[k] = v
    else if (typeof v === 'string' && /^[\w .:+-]{1,40}$/.test(v)) o[k] = v
  }
  return o
}

/** A note's name: lower-case words joined by _, optionally PostHog's own $ names. */
export function eventNameOk(name: string): boolean {
  return /^\$?[a-z_]{1,32}$/.test(name)
}

/** Whether notes may be sent: only from the live host, never on itch, never once switched off. */
export function analyticsAllowed(host: string, pref: 'on' | 'off'): boolean {
  return host === ANALYTICS_HOST && !onItch(host) && pref !== 'off'
}

function readPref(): 'on' | 'off' {
  try {
    return localStorage.getItem(ANALYTICS_KEY) === 'off' ? 'off' : 'on'
  } catch {
    return 'on'
  }
}

function host(): string {
  try {
    return location.hostname
  } catch {
    return ''
  }
}

/** The Settings switch's state: true unless the player switched play counts off. */
export function playCountsOn(): boolean {
  return readPref() !== 'off'
}

/** The Settings switch shows everywhere but itch.io. */
export function playCountsShown(): boolean {
  return !onItch(host())
}

const queue: { event: string; properties: Props; timestamp: string }[] = []
const t0 = Date.now()
let sent = 0
let timer: ReturnType<typeof setTimeout> | null = null
let base: Props | null = null

/** Switch play counts on (nothing stored) or off ("off" stored, waiting notes dropped). */
export function setPlayCounts(on: boolean): void {
  if (onItch(host())) return
  try {
    if (on) localStorage.removeItem(ANALYTICS_KEY)
    else {
      queue.length = 0
      localStorage.setItem(ANALYTICS_KEY, 'off')
    }
  } catch {
    if (!on) queue.length = 0
  }
}

/** An address with everything after the path cut off, so nothing in a query or a # can ride along. */
function bareUrl(u: string): string {
  try {
    const x = new URL(u)
    return x.origin + x.pathname
  } catch {
    return ''
  }
}

/** The facts every note shares, worked out once: where the game is, the kind of device, how it was reached. */
function baseFacts(): Props {
  if (base) return base
  const ua = navigator.userAgent || ''
  const ref = bareUrl(document.referrer)
  let tz = ''
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    /* no time zone */
  }
  let pwa = false
  try {
    pwa = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  } catch {
    /* no media queries */
  }
  base = {
    // cookieless: PostHog makes the daily code itself
    distinct_id: '$posthog_cookieless',
    $cookieless_mode: true,
    $process_person_profile: false,
    $lib: 'longlight-lite',
    token: TOKEN,
    $host: location.host,
    $pathname: location.pathname,
    $current_url: location.origin + location.pathname,
    // PostHog needs the browser's own description to make the daily code, then drops it
    $raw_user_agent: ua,
    $timezone: tz,
    $browser_language: navigator.language || '',
    $device_type: /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|iPhone|iPod|Android/i.test(ua) ? 'Mobile' : 'Desktop',
    $os: /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /CrOS/.test(ua)
            ? 'Chrome OS'
            : /Mac OS X/.test(ua)
              ? 'Mac OS X'
              : /Linux/.test(ua)
                ? 'Linux'
                : '',
    $browser: /Edg\//.test(ua) ? 'Microsoft Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '',
    $screen_width: screen.width,
    $screen_height: screen.height,
    $viewport_width: innerWidth,
    $viewport_height: innerHeight,
    $referrer: ref || '$direct',
    $referring_domain: ref ? new URL(ref).hostname : '$direct',
    site: ANALYTICS_HOST,
    version: typeof __GAME_VERSION__ === 'string' ? __GAME_VERSION__ : '',
    pwa,
  }
  return base
}

/** Send what is waiting: a beacon when the page is going away (it outlives the page), otherwise one fetch. */
function send(beacon = false): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (!queue.length) return
  const body = JSON.stringify({ api_key: TOKEN, batch: queue.splice(0), sent_at: new Date().toISOString() })
  try {
    if (beacon && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(URL_IN, new Blob([body], { type: 'text/plain' }))
      return
    }
    // offline or blocked: the notes are dropped, never kept
    fetch(URL_IN, { method: 'POST', body, headers: { 'Content-Type': 'text/plain' }, keepalive: true, credentials: 'omit' }).catch(() => {})
  } catch {
    /* dropped */
  }
}

/** Queue a note (sent a moment later, several at once). Does nothing off the live host, on itch or when switched off. */
export function track(name: string, props?: Record<string, unknown>): void {
  try {
    if (!analyticsAllowed(host(), readPref()) || sent >= MAX_NOTES || !eventNameOk(name)) return
    sent++
    const p: Props = { ...cleanProps(props), ...baseFacts() }
    p.played_s = Math.round((Date.now() - t0) / 1000)
    queue.push({ event: name, properties: p, timestamp: new Date().toISOString() })
    if (!timer) timer = setTimeout(() => send(), WAIT_MS)
  } catch {
    /* never let a note break the game */
  }
}

let started = false
let leaveFacts: (() => Record<string, unknown>) | null = null

/** What `$pageleave` says about the visit (main.ts: how smoothly it ran, the graphics tier). Filtered like any note. */
export function onLeave(facts: () => Record<string, unknown>): void {
  leaveFacts = facts
}

/** Once at boot: the Support link listener, send on hide and leave, then the page view. */
export function startAnalytics(): void {
  if (started) return
  started = true
  try {
    // the Support Longlight links (Settings, the career's final ledger)
    document.addEventListener(
      'click',
      (e) => {
        const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="https://longlight.games/support"]') : null
        if (a) track('support_tapped', { from: a.dataset.id || 'link' })
      },
      true,
    )
    // a phone often never says goodbye: send what is waiting whenever the game is put away
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') send(true)
    })
    window.addEventListener('pagehide', () => {
      let facts: Record<string, unknown> | undefined
      try {
        facts = leaveFacts?.()
      } catch {
        /* the note goes without them */
      }
      track('$pageleave', facts)
      send(true)
    })
    track('$pageview', {})
  } catch {
    /* no DOM */
  }
}
