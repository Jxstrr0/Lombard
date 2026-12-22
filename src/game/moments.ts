/**
 * The key moments of a visit, read from one state change: a flaw or a fake
 * found, their counter, the deal, a walk-out. Pure (tests/firstDeal.test.ts); the
 * sounds (audio/cues.ts) and the shake, wash and buzz (ui/feel.ts) both use it.
 */
import type { Action } from './actions'
import type { GameState } from './state'

export type FeelKind = 'flaw' | 'fake' | 'counter' | 'deal' | 'walkout'

export interface Moment {
  kind: FeelKind
  /** Cash in or out at the counter, shown by the till. */
  cash?: number
}

export function feelFor(prev: GameState, next: GameState, action: Action | { type: 'store/replace' }): Moment | null {
  if (action.type === 'store/replace' || action.type === 'career/new') return null
  const c = next.current
  const p = prev.current
  if (!c || c.visitId !== p?.visitId) return null
  const cash = next.cash - prev.cash
  if (c.outcome && c.outcome !== p.outcome) {
    if (c.outcome === 'walked') return { kind: 'walkout' }
    return cash !== 0 ? { kind: 'deal', cash } : null
  }
  const before = prev.inspect?.findings.length ?? 0
  const found = (next.inspect?.findings ?? []).slice(before).filter((f) => f.polarity === 'negative')
  if (found.length > 0) return { kind: found.some((f) => f.reveals === 'authenticity') ? 'fake' : 'flaw' }
  const rounds = (s: GameState) => (s.haggle?.history.length ?? 0) + (s.current?.sale?.history.length ?? 0)
  if (rounds(next) > rounds(prev)) return { kind: 'counter' }
  return null
}
