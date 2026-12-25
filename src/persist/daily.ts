// Adapted from SeasonTicket src/ui/career/daily.ts (2026-12-25)
/**
 * Five at the counter on this phone: the day log, the first try under way, the streak and the
 * share text. The day itself is src/game/daily.ts.
 *
 * Kept under `lombard.daily` in localStorage, never in a career, a save code, a backup file or the
 * cloud copy. Every read goes through tidyDaily, so a hand-edited record can only ever give plain
 * days, numbers and known actions, and can't stop the game opening.
 *
 * The first try counts. Leaving halfway keeps it (`run`, what the player did so far), so it goes on
 * where it stopped; once it has a result, later tries that day are practice and keep nothing.
 */
import { t } from '../data/strings'
import { tuning } from '../data/tuning'
import type { Action } from '../game/actions'
import { DAILY_ACTIONS, dailyGrade, dailyNumber, shiftDay, type DailyGrade } from '../game/daily'
import { signedRub, rub } from '../ui/format'

const KEY = 'lombard.daily'
/** More than any real day needs; a longer list isn't one of ours. */
const MAX_ACTIONS = 1_000
const MAX_SCORE = 10_000_000

export interface DailyDay {
  score: number
  /** What the house made that day. */
  house: number
}

export interface DailyLog {
  days: Record<string, DailyDay>
  run: { key: string; actions: Action[] } | null
}

/** The phone's calendar day: a new five at local midnight. */
export function todayKey(d = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

const record = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const amount = (x: unknown): x is number => Number.isInteger(x) && Math.abs(x as number) <= MAX_SCORE

/** One kept action, rebuilt from plain values, or null. */
function tidyAction(raw: unknown): Action | null {
  const a = record(raw)
  if (!a || !DAILY_ACTIONS.has(a.type as Action['type'])) return null
  const out: Record<string, unknown> = { type: a.type }
  for (const k of ['tool', 'hotspot', 'approach', 'evidenceId']) if (typeof a[k] === 'string') out[k] = a[k]
  for (const k of ['value', 'amount']) if (Number.isFinite(a[k])) out[k] = a[k]
  if (a.type === 'offer/make' && !('amount' in out)) return null
  if (a.type === 'offer/estimate' && !('value' in out)) return null
  return out as unknown as Action
}

export function tidyDaily(raw: unknown): DailyLog {
  const log: DailyLog = { days: {}, run: null }
  const src = record(raw)
  for (const [key, value] of Object.entries(record(src?.days) ?? {})) {
    const d = record(value)
    if (dailyNumber(key) > 0 && d && amount(d.score) && amount(d.house)) log.days[key] = { score: d.score, house: d.house }
  }
  const run = record(src?.run)
  if (run && typeof run.key === 'string' && dailyNumber(run.key) > 0 && Array.isArray(run.actions) && run.actions.length <= MAX_ACTIONS) {
    const actions = run.actions.map(tidyAction)
    if (actions.every((a) => a !== null)) log.run = { key: run.key, actions }
  }
  return log
}

export function loadDaily(): DailyLog {
  try {
    return tidyDaily(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return tidyDaily(null)
  }
}

function store(log: DailyLog): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(log))
  } catch {
    // Storage full or blocked: the day still plays, it just isn't kept.
  }
}

/** Notes the first try so far. Nothing once the day has its result (another tab may have finished it). */
export function keepRun(key: string, actions: Action[]): void {
  const log = loadDaily()
  if (!log.days[key]) store({ ...log, run: { key, actions } })
}

/** Keeps the first try's result, and drops days too old to matter. */
export function finishDay(key: string, day: DailyDay): void {
  const log = loadDaily()
  if (log.days[key]) return
  const oldest = shiftDay(key, -tuning.daily.keepDays)
  const days = Object.fromEntries(Object.entries({ ...log.days, [key]: day }).filter(([k]) => k >= oldest))
  store({ days, run: null })
}

/** Days in a row with a result, ending today (or yesterday, while today isn't done yet). */
export function dailyStreak(log: DailyLog, today: string): number {
  let key = log.days[today] ? today : shiftDay(today, -1)
  let n = 0
  for (; log.days[key]; key = shiftDay(key, -1)) n++
  return n
}

const SQUARE: Record<DailyGrade, string> = { house: '🟩', profit: '🟨', loss: '🟥' }

/** The last seven days as squares, oldest first: beat the house, in profit, out of pocket, not played. */
export function weekSquares(log: DailyLog, today: string): string {
  return Array.from({ length: 7 }, (_, i) => log.days[shiftDay(today, i - 6)])
    .map((d) => (d ? SQUARE[dailyGrade(d.score, d.house)] : '⬜'))
    .join('')
}

/** The share text: the day, the score, the house, the week and the streak. Nothing about the player or the items. */
export function shareText(log: DailyLog, key: string): string {
  const d = log.days[key]
  if (!d) return ''
  return t('daily.share', {
    n: dailyNumber(key),
    score: signedRub(d.score),
    house: rub(d.house),
    week: weekSquares(log, key),
    streak: dailyStreak(log, key),
  })
}
