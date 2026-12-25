/**
 * The line under the stamp once a deal is over: what the buy leaves you, or the
 * one thing that would have helped. Pure (tests/firstDeal.test.ts). It only uses
 * what the player already knows (their own estimate, the haggle they just had),
 * never the item's hidden value: the ledger tells that after closing.
 */
import { t } from '../data/strings'
import type { GameState } from '../game/state'
import { rub } from './format'

export type AftermathTone = 'good' | 'bad' | 'plain'

export function aftermath(s: GameState): { text: string; tone: AftermathTone } | null {
  const c = s.current
  if (!c || c.phase !== 'resolved') return null
  if (c.kind === 'seller') {
    const est = s.inspect?.estimate ?? null
    if (c.outcome === 'bought' && c.price !== undefined && est !== null) {
      const room = est - c.price
      return room > 0
        ? { text: t('after.room', { worth: rub(est), room: rub(room) }), tone: 'good' }
        : { text: t('after.noRoom', { worth: rub(est) }), tone: 'bad' }
    }
    if (c.outcome === 'pawned') return { text: t('after.pawned'), tone: 'plain' }
    if (c.outcome === 'walked' && s.haggle) {
      const last = s.haggle.history[s.haggle.history.length - 1]
      if (last?.approach === 'walk') return { text: t('after.threat'), tone: 'bad' }
      if (last?.response.mood === 'insulted') return { text: t('after.insulted'), tone: 'bad' }
      return { text: t('after.outOfTime', { ask: rub(s.haggle.ask) }), tone: 'bad' }
    }
    if (c.outcome === 'passed' && s.inspect?.findings.some((f) => f.polarity === 'negative' && f.reveals === 'authenticity')) {
      return { text: t('after.goodPass'), tone: 'good' }
    }
  }
  if (c.kind === 'buyer' && c.sale && c.outcome === 'walked') {
    return { text: t('after.buyerWalked', { offer: rub(c.sale.offer) }), tone: 'bad' }
  }
  return null
}
