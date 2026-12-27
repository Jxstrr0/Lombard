// Adapted from Bump Stop src/persist/cloud.ts (8 December 2026)
// Cloud backup: a copy of the career slots' save codes kept online, so they
// survive a lost phone or a cleared browser. Off until the player switches
// it on (Kelbo, 8 December 2026: cloud saves in every game, free, opt-in).
// Lombard's copy holds all three slots (game/save/cloudCopy.ts), and its
// words live in src/data/strings/en.ts ('cloud.*').
//
// Server: Longlight's cloud saves Worker at saves.longlight.games (source
// and tests in Jxstrr0/Kelbo.Website, .github/worker/saves.js).
// PUT /v1/<game>/<cloud code> with { savedAt, code }; GET the same address
// brings it back. A PUT also says which copy it means to replace (`over`, the
// time the server gave that copy; 0 for none). If another phone's copy got in
// first, the server writes nothing and answers 409, and the game looks again
// (1.15.3.0). The Worker only checks the copy looks like this game's
// code: the game runs it through its own restore, with every save check,
// before using it.
//
// The cloud code: 16 letters and numbers made on this phone (about 79 bits,
// so nobody can guess one). It is the only key to the copy, so it lives in
// its own storage key on this phone only, like the Passport stamp: never in
// a backup code or the save, and never sent in a body (the Worker files
// copies under a hash). Every storage call is wrapped: private windows and
// full storage never stop the game.

import { t } from '../data/strings'

const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ' // no 0, 1, I, L or O to misread
const KEEPALIVE_MAX = 60_000 // a keepalive request may carry about 64 KB at most
const MAX_TIME = 8.64e15
const LOOK_TRUST = 60_000 // a look at the copy up there is good for a minute (the Worker takes about 30 reads in ten)
const LOOK_TRUST_LEAVING = 300_000 // as the page closes there is no time to look: go by one from the last five minutes

export interface CloudState {
  code: string | null
  on: boolean
  last: number
  fp: string
  /** Copies sent with no answer yet, their fingerprints run together. The one up there may be any of them (1.15.1.0). */
  tryFp?: string
  /** The server's own time (`receivedAt`) for the copy `fp`, 0 for "none up there". Not there when the server didn't say. */
  at?: number
}

/** Thrown by `backup` when a save on the phone can't be read: a copy without it must not replace a good one. */
export class UnreadSave extends Error {}

export interface CloudOptions {
  /** e.g. 'https://saves.longlight.games/v1/ontherecord/' */
  url: string
  /** this phone's storage key for the cloud settings */
  key: string
  /** the game's backup copy as it stands, or null when there is nothing worth keeping */
  backup: () => Promise<string | null>
  /** true while the game is mid-moment (a fight, a run) and a send should wait */
  busy?: () => boolean
  /** told after every change of state, so an open screen can redraw */
  changed?: () => void
  /** quiet time before a copy goes up, ms */
  wait?: number
}

export type CloudFind = { ok: true; backup: string; savedAt: number } | { ok: false; reason: string }

export function cleanCloudCode(text: unknown): string | null {
  // Only text can be a code: String() on an object with a broken toString threw, and a forged key stopped every launch (1.9.0.1).
  const c = (typeof text === 'string' ? text : '').toUpperCase().replace(/[^0-9A-Z]/g, '')
  return c.length === 16 && [...c].every((ch) => ABC.includes(ch)) ? c : null
}

/** "K7QF2MXP9WCDHT4R" -> "K7QF-2MXP-9WCD-HT4R" */
export const showCloudCode = (code: string): string => code.replace(/(.{4})(?=.)/g, '$1-')

export function newCloudCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  let out = ''
  while (out.length < 16) {
    for (const b of random(24)) if (b < 248 && out.length < 16) out += ABC[b % 31] // 248 = 8 x 31: every letter equally likely
  }
  return out
}

/** cyrb128: spots a change, nothing more (the Worker checks every copy on its own). */
export function fingerprint(str: string): string {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  h1 ^= h2 ^ h3 ^ h4
  h2 ^= h1
  h3 ^= h1
  h4 ^= h1
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('')
}

const FP = 32 // letters in one fingerprint
const TRIES = 8 // unanswered copies remembered

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TIME

/** The server's time for a copy, or undefined when the answer has none (then a send can't say what it replaces). */
const serverTime = (data: unknown): number | undefined => {
  const at = (data as { receivedAt?: unknown } | null)?.receivedAt
  return num(at) && at > 0 && Number.isInteger(at) ? at : undefined
}

/** This phone's cloud settings from storage text; anything odd reads as "off, no code". */
export function readCloudState(raw: string | null): CloudState {
  let o: unknown
  try {
    o = JSON.parse(raw ?? 'null')
  } catch {
    o = null
  }
  const r = (o && typeof o === 'object' && !Array.isArray(o) ? o : {}) as Record<string, unknown>
  const hex = (v: unknown, most = FP) => (typeof v === 'string' ? v.replace(/[^0-9a-f]/g, '').slice(0, most) : '')
  const tryFp = hex(r.tryFp, FP * TRIES)
  return {
    code: cleanCloudCode(r.code),
    on: r.on === true,
    last: num(r.last) ? r.last : 0,
    fp: hex(r.fp),
    ...(tryFp ? { tryFp } : {}),
    ...(num(r.at) && Number.isInteger(r.at) ? { at: r.at } : {}),
  }
}

const ago = (at: number): string => {
  const m = Math.round((Date.now() - at) / 60000)
  if (m < 1) return t('cloud.when.now')
  if (m < 60) return t('cloud.when.min', { n: m })
  if (m < 24 * 60) return t('cloud.when.hours', { n: Math.round(m / 60) })
  return t('cloud.when.date', { date: new Date(at).toLocaleDateString('en-CA') })
}

export class Cloud {
  private s: CloudState | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private sending = false
  private dirty = false
  private force = false
  /** False when the last write to storage failed: what this tab remembers is then newer than what is stored. */
  private kept = true
  /** '', 'offline', 'failed', 'big', 'unread' (a save here can't be read) or 'newer' (another phone sent a different copy: paused until the player picks) */
  error = ''
  /** When the copy up there was last seen to be this phone's own. */
  private lookedAt = 0
  /** Fingerprint of the other phone's copy, while `error` is 'newer'. */
  private theirs = ''
  /** An open screen that shows the cloud's state sets this to redraw itself. */
  onChange: (() => void) | null = null

  private readonly o: CloudOptions

  constructor(o: CloudOptions) {
    this.o = o
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        if (this.dirty) void this.send(true)
      })
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.dirty) void this.send(true)
      })
      window.addEventListener('online', () => {
        if (this.dirty) void this.send(false)
      })
    }
  }

  get state(): CloudState {
    this.s ??= this.stored() ?? readCloudState(null)
    return this.s
  }

  /** The settings as this phone's storage has them now (another tab may have written them), or null. */
  private stored(): CloudState | null {
    try {
      const raw = localStorage.getItem(this.o.key)
      return raw ? readCloudState(raw) : null
    } catch {
      return null
    }
  }

  /**
   * Two tabs share one phone's settings: take up what another tab sent, switched or restored since (1.15.1.0).
   * Whatever this tab last made of the cloud is then out of date, so the next send looks again.
   */
  private sync(): void {
    const now = this.kept && !this.sending ? this.stored() : null
    const was = this.state
    if (!now || (now.code === was.code && now.on === was.on && now.fp === was.fp)) return
    if (now.code !== was.code || this.error === 'newer') this.lookedAt = 0
    this.error = ''
    delete was.tryFp // changed in place: a send that is waiting holds this same object
    delete was.at
    Object.assign(was, now)
    this.tell()
  }

  /** Copies another tab here sent and got no answer to are this phone's own too: keep them when this tab writes the settings (1.15.3.0). */
  private keepTries(c: CloudState): void {
    const now = this.kept ? this.stored() : null
    if (now?.tryFp && now.code === c.code && now.fp === c.fp) c.tryFp = now.tryFp
  }

  private store(): void {
    try {
      localStorage.setItem(this.o.key, JSON.stringify(this.state))
      this.kept = true
    } catch {
      this.kept = false
      // Storage full or blocked: the switch still works for this visit.
    }
  }

  private tell(): void {
    try {
      this.o.changed?.()
      this.onChange?.()
    } catch {
      // A screen that can't redraw never stops a backup.
    }
  }

  /** True when cloud backup is on and its last copy is newer than `days`. */
  fresh(days: number): boolean {
    const c = this.state
    return c.on && !!c.code && c.last > 0 && Date.now() - c.last < days * 864e5
  }

  /** The game just saved: a copy goes up once things go quiet. */
  soon(): void {
    if (!this.state.on) return
    this.dirty = true
    if (this.timer === undefined) this.timer = setTimeout(() => void this.send(false), this.o.wait ?? 15000)
  }

  setOn(on: boolean): void {
    this.sync()
    this.keepTries(this.state)
    this.state.on = on
    this.error = ''
    this.lookedAt = 0
    this.store()
    if (on) {
      this.dirty = true
      void this.send(false)
    }
    this.tell()
  }

  /** "Back up now": send even an unchanged game. */
  now(): void {
    this.force = true
    this.dirty = true
    void this.send(false)
  }

  /** The other phone's copy may go: this phone's careers are the ones to keep. */
  keepMine(): void {
    this.sync()
    if (this.error !== 'newer') return
    this.state.fp = this.theirs
    this.error = ''
    this.store()
    this.now()
    this.tell()
  }

  /**
   * Is the copy up there the one this phone knows? Another phone on the same cloud code may have played on, and
   * an older career must not land on top of it (1.15.1.0). Null when this page sent one itself meanwhile, so the
   * answer is out of date. Throws when the cloud doesn't answer.
   */
  private async look(code: string, mine: string): Promise<boolean | null> {
    if (Date.now() - this.lookedAt < LOOK_TRUST) return true
    const c = this.state
    const had = c.fp
    const r = await fetch(this.o.url + code, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (r.status !== 404 && !r.ok) throw new Error(`cloud ${r.status}`)
    const data = r.status === 404 ? null : ((await r.json()) as { code?: unknown } | null)
    if (c.fp !== had) return null
    if (r.status === 404) c.at = 0
    else {
      const there = fingerprint(typeof data?.code === 'string' ? data.code : '')
      // Another tab here may have sent it after this one last read the settings.
      const tab = this.stored()
      const ours = [c.fp, c.tryFp, mine, ...(tab?.code === code ? [tab.fp, tab.tryFp] : [])]
      if (!ours.some((fps) => fps?.includes(there))) {
        this.theirs = there
        return false
      }
      c.fp = there
      c.at = serverTime(data)
    }
    if (c === this.s) this.lookedAt = Date.now() // not if another code was restored while this one was asked about
    return true
  }

  /** `again`: the last try was refused because the copy up there had changed. That is worth one more look, not a loop. */
  async send(leaving: boolean, again = false): Promise<void> {
    clearTimeout(this.timer)
    this.timer = undefined
    this.sync()
    const c = this.state
    if (this.error === 'newer') return // paused until the player picks a copy
    if (!c.on || (!this.dirty && !this.force)) return
    const busy = this.o.busy?.() ?? false
    if (!leaving && (this.sending || busy)) {
      this.timer = setTimeout(() => void this.send(false), this.o.wait ?? 15000)
      return
    }
    if (leaving && busy) return
    let code: string | null
    try {
      code = await this.o.backup()
    } catch (err) {
      if (err instanceof UnreadSave) {
        this.error = 'unread'
        this.tell()
        return
      }
      code = null
    }
    if (this.error === 'unread') this.error = ''
    if (!code) {
      this.dirty = false
      return
    }
    const fp = fingerprint(code)
    if (fp === c.fp && !this.force) {
      this.dirty = false
      return
    }
    if (leaving && code.length > KEEPALIVE_MAX) return // too big to go as the page closes: it goes next time
    if (leaving && c.code && Date.now() - this.lookedAt > LOOK_TRUST_LEAVING) return // not sure whose copy is up there: next time
    if (!c.code) {
      c.code = newCloudCode()
      c.at = 0
      this.store()
    }
    this.dirty = false
    this.sending = true
    const was = this.force
    this.force = false
    let moved = false
    try {
      const own = leaving || (await this.look(c.code, fp))
      if (own === false) this.error = 'newer'
      if (own === null) moved = true
      if (!own) return
      this.keepTries(c)
      if (!c.tryFp?.includes(fp)) c.tryFp = ((c.tryFp ?? '') + fp).slice(-FP * TRIES)
      this.store()
      const r = await fetch(this.o.url + c.code, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ savedAt: Date.now(), code, over: c.at }), // no `over` when `at` isn't known
        keepalive: leaving,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (r.status === 413) this.error = 'big'
      else if (r.status === 409) {
        moved = true
        this.lookedAt = 0
      } else if (!r.ok) throw new Error(`cloud ${r.status}`)
      else {
        c.at = serverTime(await r.json())
        c.last = Date.now()
        c.fp = fp
        delete c.tryFp
        if (c === this.s) this.lookedAt = Date.now()
        this.error = ''
        this.store()
      }
    } catch {
      this.dirty = true
      this.force = was
      this.error = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'failed'
      if (!leaving) this.timer = setTimeout(() => void this.send(false), 60000)
    } finally {
      this.sending = false
      this.tell()
      if (moved) {
        // Another copy got in first and nothing was written: this one waits for a fresh look.
        this.dirty = true
        this.force = was
        if (!leaving && !again) await this.send(false, true)
        else this.timer ??= setTimeout(() => void this.send(false), this.o.wait ?? 15000)
      }
    }
  }

  /** Fetch the copy filed under a typed cloud code. The backup text is
   *  someone else's data until the game's own restore has checked it. */
  async find(text: string): Promise<CloudFind> {
    const code = cleanCloudCode(text)
    if (!code) return { ok: false, reason: t('cloud.badCode') }
    try {
      const r = await fetch(this.o.url + code, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (r.status === 404) return { ok: false, reason: t('cloud.notFound') }
      if (!r.ok) throw new Error(`cloud ${r.status}`)
      const data: unknown = await r.json()
      const d = (data && typeof data === 'object' && !Array.isArray(data) ? data : {}) as Record<string, unknown>
      if (typeof d.code !== 'string' || !d.code) return { ok: false, reason: t('cloud.unreadable') }
      return { ok: true, backup: d.code, savedAt: num(d.savedAt) ? Math.min(d.savedAt, Date.now()) : Date.now() }
    } catch {
      return {
        ok: false,
        reason: typeof navigator !== 'undefined' && navigator.onLine === false ? t('cloud.findOffline') : t('cloud.noAnswer'),
      }
    }
  }

  /** After a cloud copy has been checked and restored: this phone backs up to that code from now on. */
  adopt(text: string, savedAt: number, copy: string): void {
    const code = cleanCloudCode(text)
    if (!code) return
    // The careers on this phone are now the copy in the cloud: nothing to send until they change.
    this.s = { code, on: true, last: savedAt, fp: fingerprint(copy) }
    this.dirty = false
    this.error = ''
    this.lookedAt = 0
    this.store()
    this.tell()
  }

  /** One short word or two for the heading: "Off", "Backed up 3 min ago". */
  status(): string {
    const c = this.state
    if (!c.on) return t('cloud.status.off')
    if (this.error === 'offline') return t('cloud.status.offline')
    if (this.error === 'newer' || this.error === 'unread') return t('cloud.status.paused')
    if (this.error) return t('cloud.status.failed')
    return c.last ? t('cloud.status.done', { when: ago(c.last) }) : t('cloud.status.on')
  }

  /** The line under the heading. */
  info(): string {
    const c = this.state
    if (!c.on) return c.code ? t('cloud.info.offWithCode') : t('cloud.info.off')
    if (this.error === 'offline') return t('cloud.info.offline')
    if (this.error === 'big') return t('cloud.info.big')
    if (this.error === 'newer') return t('cloud.info.newer')
    if (this.error === 'unread') return t('cloud.info.unread')
    if (this.error) return t('cloud.info.failed')
    return c.code ? t('cloud.info.keep') : t('cloud.info.soon')
  }
}
