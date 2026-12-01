/**
 * The Longlight Passport (https://longlight.games/passport), a studio piece.
 *
 * The Passport collects a small "stamp" from every Longlight game: its name, version and a few
 * headline numbers. This builds Lombard's stamp from the career and keeps it in localStorage under
 * `lombard.passport` (the career itself lives in IndexedDB, but the bridge page,
 * public/passport-stamp.html, can only read localStorage). The Passport opens that page in a hidden
 * frame to read it; the "Add to Longlight Passport" button in Settings sends the same stamp by link.
 *
 * Numbers only: never the shop name the player typed, a customer, an item or the seed.
 * `career_complete` = the career has reached one of its endings (state.career.end).
 * The stamp is not a save: it is rebuilt from the career after every autosave (main.ts).
 * passportStamp.ts beside this file is the studio kit, copied in unchanged.
 */
import { t } from '../data/strings'
import type { GameState } from '../game/state'
import { makeStamp, openPassport, passportSupported, saveStamp, type PassportStamp, type PassportStat } from './passportStamp'

const KEY = 'lombard.passport'
let last = ''

const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

/** The stamp for a career, or null before the shop has opened its first day. */
export function careerStamp(state: GameState | null): PassportStamp | null {
  if (!state || state.meta.intro) return null
  const s = state.stats
  const stats: PassportStat[] = [{ id: 'days', label: t('passport.days'), value: whole(state.calendar.day) }]
  const more: [string, string, number, string?][] = [
    ['bought', t('passport.bought'), whole(s.itemsBought)],
    ['sold', t('passport.sold'), whole(s.itemsSold)],
    ['best_flip', t('passport.bestFlip'), whole(s.bestDeal), '₽'],
    ['helped', t('passport.helped'), whole(s.peopleHelped)],
    ['customers', t('passport.customers'), whole(s.customersSeen)],
  ]
  for (const [id, label, value, unit] of more) if (value) stats.push(unit ? { id, label, value, unit } : { id, label, value })
  return makeStamp({
    game: 'lombard',
    // The build fills in __GAME_VERSION__ (vite.config.ts); plain tests have none.
    ver: typeof __GAME_VERSION__ === 'string' ? __GAME_VERSION__ : '0.0.0.0',
    headline: t('passport.headline', { day: String(whole(state.calendar.day) || 1) }),
    stats: stats.slice(0, 6),
    flags: state.career.end ? ['career_complete'] : [],
  })
}

/** After each autosave: keep the stamp for the bridge page, writing only when it changed. */
export function syncPassport(state: GameState | null): void {
  try {
    const s = careerStamp(state)
    if (!s) return
    const j = JSON.stringify(s)
    if (j !== last && saveStamp(KEY, s)) last = j
  } catch {
    // play on
  }
}

/** Can this browser open the Passport? */
export const canOpenPassport = (): boolean => passportSupported()

/** The Settings button: save the stamp, then open the Passport straight from the tap. False when there's nothing to send yet. */
export function openCareerPassport(state: GameState | null): boolean {
  const s = careerStamp(state)
  if (!s) return false
  syncPassport(state)
  openPassport(s).catch(() => undefined)
  return true
}
