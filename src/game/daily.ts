/**
 * Five at the counter: the daily challenge (1.14.0.0, Kelbo, Dec 25, 2026). Five sellers, the same
 * five for everyone that day, 60,000 rubles and one go: inspect, haggle, buy or pass. The score is
 * what the things you bought are really worth, less what you paid.
 *
 * Pure: everything comes from the day's key ('YYYY-MM-DD'), which the caller reads off the phone's
 * calendar. The day is a throwaway GameState on the ordinary reducer, never saved as a career.
 * `state.daily` marks it, and nextCustomer (actions.ts) starts each visit on that seller's own
 * seed, so how you treat one seller never changes the next one or your luck with them.
 *
 * Adding items, customers or haggling changes to the game changes the days still to come, and
 * today's for anyone who hasn't played it yet.
 */
import { getItemDef } from '../data/items'
import { tuning } from '../data/tuning'
import { reducer, type Action } from './actions'
import { claimedValue } from './appraise/value'
import { generateDayQueue } from './customers/walkins'
import { availableTools } from './inspect/available'
import { hashString, Rng } from './rng'
import { createInitialState, type GameState } from './state'
import type { ToolId } from './schema/item'

const DAY_MS = 86_400_000
const KEY = /^\d{4}-\d{2}-\d{2}$/
const dayMs = (key: string): number => Date.parse(`${key}T00:00:00Z`)

/** A real calendar day as 'YYYY-MM-DD' (not Feb 30). */
export function isDayKey(key: unknown): key is string {
  if (typeof key !== 'string' || !KEY.test(key)) return false
  const ms = dayMs(key)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === key
}

export const shiftDay = (key: string, days: number): string => new Date(dayMs(key) + days * DAY_MS).toISOString().slice(0, 10)

/** The day's number (#1 on the first day), or 0 before it. */
export const dailyNumber = (key: string): number =>
  isDayKey(key) ? Math.max(0, Math.round((dayMs(key) - dayMs(tuning.daily.firstDay)) / DAY_MS) + 1) : 0

function drawDay(key: string, attempt: number): GameState {
  const d = tuning.daily
  const seed = hashString(`lombard:daily:${key}:${attempt}`)
  const base = createInitialState(seed, `daily-${key}`)
  let id = 0
  // newsRead false: the card (ui/screens/daily.ts) holds the door until the player opens it.
  const queue = generateDayQueue(new Rng(seed), d.sellers, (prefix) => `${prefix}${++id}`).map((v) => ({
    visitId: v.visitId,
    kind: 'seller' as const,
    wants: 'sell' as const, // nobody pawns here: a loan has no result by closing time
    customer: v.customer,
    item: v.item!,
    patience: Number.MAX_SAFE_INTEGER, // nobody gives up waiting
  }))
  return {
    ...base,
    meta: { ...base.meta, nextId: id + 1, intro: false },
    daily: { key },
    cash: d.cash,
    // The newer price guide: the old one has no phones or electronics, and there's no shop here to buy it in.
    shop: { ...base.shop, name: '', upgrades: ['reference_2'] },
    queue,
    day: { ...base.day, phase: 'open', total: d.sellers, openingCash: d.cash, nextArrival: 0, newsRead: false },
  }
}

/** The day's opening state and what the house (a careful buyer) made of it. */
export function createDaily(key: string): { state: GameState; house: number } {
  const d = tuning.daily
  for (let attempt = 0; ; attempt++) {
    const state = drawDay(key, attempt)
    const house = houseScore(state)
    // A day needs something to catch, something worth buying and five different things.
    const items = state.queue.flatMap((v) => v.item ?? [])
    const varied = new Set(items.map((i) => i.defId)).size === items.length
    const good = varied && items.some((i) => i.authenticity !== 'genuine') && house >= d.minHouse && house <= d.maxHouse
    if (good || attempt >= d.maxDraws) return { state, house }
  }
}

/** All five served and the last one gone. */
export const dailyDone = (state: GameState): boolean => !state.current && state.queue.length === 0

/** Real value of everything bought, less what was paid. */
export const dailyScore = (state: GameState): number =>
  state.inventory.reduce((sum, i) => sum + i.trueValue - (state.paid[i.id] ?? 0), 0)

export interface DailyRow {
  name: string
  seller: string
  fake: boolean
  worth: number
  /** What you paid, or null when it left with its owner. */
  paid: number | null
}

/** The closing sheet: every item, what it was really worth and what you did. */
export function dailyRows(opening: GameState, end: GameState): DailyRow[] {
  return opening.queue.flatMap((v) =>
    v.item
      ? [{
          name: getItemDef(v.item.defId).name,
          seller: v.customer.name,
          fake: v.item.authenticity !== 'genuine',
          worth: v.item.trueValue,
          paid: end.paid[v.item.id] ?? null,
        }]
      : [],
  )
}

export type DailyGrade = 'house' | 'profit' | 'loss'

export const dailyGrade = (score: number, house: number): DailyGrade => (score >= house ? 'house' : score > 0 ? 'profit' : 'loss')

/**
 * The house: a careful buyer who uses every tool, walks away from a red flag and starts low.
 * It goes by findings and the price guide, never by the hidden value.
 */
function houseScore(opening: GameState): number {
  let state = opening
  for (let step = 0, round = 0; step < 400 && !dailyDone(state); step++) {
    const c = state.current
    if (!c || c.phase === 'resolved') round = 0
    const next = reducer(state, houseAction(state, round))
    if (c?.phase === 'offer') round++
    // Refused (short of cash, or nothing left to try): let this one go.
    state = next === state ? reducer(state, { type: 'counter/pass' }) : next
  }
  return dailyScore(state)
}

function houseAction(state: GameState, round: number): Action {
  const h = tuning.daily.house
  const c = state.current
  if (!c) return { type: 'counter/next' }
  if (c.phase === 'resolved') return { type: 'counter/dismiss' }
  if (c.phase === 'present') return { type: 'counter/inspect' }
  const def = getItemDef(c.item!.defId)
  if (c.phase === 'inspect') {
    const usable = new Set(availableTools(state, def).filter((t) => t.usable).map((t) => t.tool))
    const used = Object.values(state.inspect?.toolUses ?? {}).reduce((a, n) => a + (n ?? 0), 0)
    const tool = (h.tools as readonly ToolId[]).filter((t) => usable.has(t))[used]
    return tool ? { type: 'inspect/useTool', tool } : { type: 'inspect/done' }
  }
  if ((state.inspect?.findings ?? []).some((f) => f.polarity === 'negative' && f.reveals === 'authenticity')) return { type: 'counter/pass' }
  const estimate = claimedValue(def, c.item!) * h.trust
  const ask = state.haggle?.ask
  if (ask !== undefined && ask <= estimate * h.acceptAskAt) return { type: 'offer/acceptAsk' }
  const share = h.openAt + h.step * round
  return share > h.maxAt ? { type: 'counter/pass' } : { type: 'offer/make', amount: Math.round(estimate * share), approach: 'straight' }
}

/**
 * A day under way is kept as the list of what the player did, and played again on the reducer when
 * they come back (the clock's ticks don't matter: nobody leaves). Only these actions count.
 */
export const DAILY_ACTIONS: ReadonlySet<Action['type']> = new Set<Action['type']>([
  'counter/inspect', 'inspect/useTool', 'inspect/done', 'inspect/back', 'offer/estimate', 'offer/make', 'offer/acceptAsk', 'counter/pass', 'counter/dismiss',
])

/** Plays the kept actions again. Anything that no longer fits (a hand-edited record, a new version) starts the day over. */
export function replayDaily(opening: GameState, actions: readonly Action[]): GameState {
  // The card is behind them once they've done anything.
  let state = actions.length > 0 ? reducer(opening, { type: 'news/dismiss' }) : opening
  try {
    for (const a of actions) {
      if (!DAILY_ACTIONS.has(a.type)) return opening
      if (!state.current) state = reducer(state, { type: 'counter/next' })
      const next = reducer(state, a)
      if (next === state) return opening
      state = next
    }
    return Number.isFinite(dailyScore(state)) && Number.isFinite(state.cash) ? state : opening
  } catch {
    return opening
  }
}
