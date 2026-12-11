/**
 * Anonymous play counts (persist/analytics.ts): what a note may carry, where it is
 * sent from, the player's switch, the one POST it builds, and that the switch's key
 * never rides along in a save code or the cloud copy.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeSaveCode } from '../src/game/save/code'
import { joinSlots } from '../src/game/save/cloudCopy'
import { ANALYTICS_HOST, ANALYTICS_KEY, analyticsAllowed, cleanProps, eventNameOk, onItch } from '../src/persist/analytics'
import { startedState } from './helpers'

function fakeStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
  }
}

/** A pretend browser at the given address, with fetch recorded. */
function browserAt(hostname: string) {
  const fetch = vi.fn(() => Promise.resolve(new Response('')))
  vi.stubGlobal('localStorage', fakeStorage())
  vi.stubGlobal('location', { hostname, host: hostname, pathname: '/', origin: `https://${hostname}` })
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1', language: 'en-CA' })
  vi.stubGlobal('document', { referrer: 'https://longlight.games/games.html?from=x#top' })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
  vi.stubGlobal('screen', { width: 390, height: 844 })
  vi.stubGlobal('innerWidth', 390)
  vi.stubGlobal('innerHeight', 844)
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('what a note may carry', () => {
  it('keeps plain numbers, true or false and short plain words only', () => {
    expect(
      cleanProps({
        day: 12,
        in_profit: true,
        how: 'continue',
        from: 'settings-support',
        load_s: 2.4,
        bad: Number.NaN,
        inf: Number.POSITIVE_INFINITY,
        shop: 'Lombard <b>',
        long: 'x'.repeat(41),
        Upper: 1,
        'two-words': 1,
        nested: { a: 1 },
        list: [1, 2],
        nothing: null,
        code: 'LMB1.abc$def',
      }),
    ).toEqual({ day: 12, in_profit: true, how: 'continue', from: 'settings-support', load_s: 2.4 })
    expect(cleanProps(null)).toEqual({})
    expect(cleanProps('day')).toEqual({})
  })

  it('takes lower-case note names and PostHog’s own $ names', () => {
    expect(eventNameOk('game_ready')).toBe(true)
    expect(eventNameOk('$pageview')).toBe(true)
    expect(eventNameOk('Game_Ready')).toBe(false)
    expect(eventNameOk('day closed')).toBe(false)
    expect(eventNameOk('a'.repeat(33))).toBe(false)
  })
})

describe('where notes are sent from', () => {
  it('only the live host, never itch.io, never once switched off', () => {
    expect(analyticsAllowed(ANALYTICS_HOST, 'on')).toBe(true)
    expect(analyticsAllowed(ANALYTICS_HOST, 'off')).toBe(false)
    expect(analyticsAllowed('localhost', 'on')).toBe(false)
    expect(analyticsAllowed('jxstrr0.github.io', 'on')).toBe(false)
    expect(analyticsAllowed('html-classic.itch.zone', 'on')).toBe(false)
    expect(onItch('html-classic.itch.zone')).toBe(true)
    expect(onItch('kelbo.itch.io')).toBe(true)
    expect(onItch('v6p9d9t4.ssl.hwcdn.net')).toBe(true)
    expect(onItch(ANALYTICS_HOST)).toBe(false)
    expect(onItch('notitch.io')).toBe(false)
  })
})

describe('sending', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('builds one cookieless POST with the base facts, 1.5 s after the first note', async () => {
    const fetch = browserAt(ANALYTICS_HOST)
    const a = await import('../src/persist/analytics')
    a.track('game_started', { how: 'new', first: true, shop: 'Typed <name>' })
    a.track('day_closed', { day: 1, in_profit: false })
    expect(fetch).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1500)
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://us.i.posthog.com/i/v0/e/')
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'text/plain' } })
    const body = JSON.parse(init.body as string) as { api_key: string; sent_at: string; batch: { event: string; properties: Record<string, unknown> }[] }
    expect(body.api_key).toMatch(/^phc_/)
    expect(body.batch.map((n) => n.event)).toEqual(['game_started', 'day_closed'])
    const p = body.batch[0]!.properties
    expect(p).toMatchObject({
      how: 'new',
      first: true,
      distinct_id: '$posthog_cookieless',
      $cookieless_mode: true,
      $process_person_profile: false,
      $lib: 'longlight-lite',
      site: ANALYTICS_HOST,
      $device_type: 'Mobile',
      $os: 'iOS',
      $referrer: 'https://longlight.games/games.html',
      $referring_domain: 'longlight.games',
      pwa: false,
    })
    expect(p.shop).toBeUndefined()
    expect(typeof p.played_s).toBe('number')
  })

  it('sends nothing off the live host, and nothing once switched off (the queue is dropped)', async () => {
    let fetch = browserAt('localhost')
    let a = await import('../src/persist/analytics')
    a.track('game_ready', { load_s: 1 })
    vi.advanceTimersByTime(2000)
    expect(fetch).not.toHaveBeenCalled()

    vi.resetModules()
    fetch = browserAt(ANALYTICS_HOST)
    a = await import('../src/persist/analytics')
    expect(a.playCountsOn()).toBe(true)
    a.track('game_ready', { load_s: 1 })
    a.setPlayCounts(false)
    expect(localStorage.getItem(ANALYTICS_KEY)).toBe('off')
    expect(a.playCountsOn()).toBe(false)
    a.track('day_closed', { day: 2 })
    vi.advanceTimersByTime(2000)
    expect(fetch).not.toHaveBeenCalled()
    // Back on: nothing is stored while on.
    a.setPlayCounts(true)
    expect(localStorage.getItem(ANALYTICS_KEY)).toBeNull()
  })

  it('stops at 400 notes a visit', async () => {
    const fetch = browserAt(ANALYTICS_HOST)
    const a = await import('../src/persist/analytics')
    for (let i = 0; i < 450; i++) a.track('day_closed', { day: i })
    vi.advanceTimersByTime(1500)
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect((JSON.parse(init.body as string) as { batch: unknown[] }).batch).toHaveLength(400)
  })
})

describe('the switch is not a save', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('never rides along in a save code or the cloud copy', () => {
    vi.stubGlobal('localStorage', fakeStorage())
    localStorage.setItem(ANALYTICS_KEY, 'off')
    const s = startedState(5, 'counts')
    const code = encodeSaveCode(s)
    const cloud = joinSlots([s, null, null])!
    for (const text of [code, cloud, JSON.stringify(s)]) {
      expect(text).not.toContain('analytics')
      expect(text).not.toContain(ANALYTICS_KEY)
    }
  })
})
