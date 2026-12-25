import { describe, expect, it } from 'vitest'
import { makeSamples } from '../src/audio/made'
import { MADE_SOUND_IDS } from '../src/data/audio'
import { reducer, type Action } from '../src/game/actions'
import { estimateRange } from '../src/game/inspect/available'
import { feelFor } from '../src/game/moments'
import type { GameState } from '../src/game/state'
import { aftermath } from '../src/ui/aftermath'
import { typeDigits } from '../src/ui/components/numpad'
import { guideStep } from '../src/ui/guide'
import { startedState } from './helpers'

/** The first seller of day 1 at the counter. Seed 7 brings a phone, which the old price guide leaves out. */
function firstSeller(): GameState {
  let s = startedState(7, 'career-first')
  s = reducer(s, { type: 'day/open' })
  s = reducer(s, { type: 'news/dismiss' })
  const i = s.queue.findIndex((v) => v.kind === 'seller')
  s = { ...s, queue: [s.queue[i]!, ...s.queue.filter((_, j) => j !== i)] }
  return reducer(s, { type: 'counter/next' })
}

const play = (s: GameState, ...actions: Action[]) => actions.reduce(reducer, s)

const atOffer = (defId = 'phone_severin_k1') => {
  const s = play(firstSeller(), { type: 'counter/inspect' })
  const c = s.current!
  const swapped = { ...s, current: { ...c, item: { ...c.item!, defId } } } as GameState
  return play(swapped, { type: 'inspect/done' })
}

const resolved = (s: GameState, patch: object): GameState =>
  ({ ...s, current: { ...s.current!, phase: 'resolved', ...patch } }) as GameState

describe('the first-deal tips', () => {
  it('follow what the player does, one step at a time', () => {
    let s = firstSeller()
    expect(guideStep(s)).toBe('meet')
    s = play(s, { type: 'counter/inspect' })
    expect(guideStep(s)).toBe('look')
    s = play(s, { type: 'inspect/useTool', tool: 'scale' })
    expect(guideStep(s)).toBe('more')
    s = play(s, { type: 'inspect/done' })
    expect(guideStep(s)).toBe('worth')
    expect(guideStep(resolved(s, { outcome: 'bought' }))).toBe('bought')
    expect(guideStep(resolved(s, { outcome: 'walked' }))).toBe('gone')
  })

  it('gives the first buy a free price range, even for goods the old guide leaves out', () => {
    const s = atOffer()
    const range = estimateRange(s)!
    expect(range.hi).toBeGreaterThan(range.lo)
  })

  it('keeps the free range for goods the old guide leaves out through day 1, and only day 1', () => {
    const bought = (s: GameState) => ({ ...s, stats: { ...s.stats, itemsBought: 1 } })
    const phone = bought(atOffer())
    expect(estimateRange(phone)).not.toBeNull()
    const day2 = { ...phone, calendar: { ...phone.calendar, day: 2 } }
    expect(estimateRange(day2)).toBeNull()
    expect(guideStep(day2)).toBe('price')
    // Anything the old guide does list still takes a look in the book.
    expect(estimateRange(bought(atOffer('gold_chain_anchor_585')))).toBeNull()
  })
})

describe('the counter tip', () => {
  it('only points at Accept when their price is under the player’s own estimate', () => {
    const s = atOffer()
    const at = (ask: number) => ({ ...s, inspect: { ...s.inspect!, estimate: 5000 }, haggle: { ...s.haggle!, ask, history: [{}] } }) as unknown as GameState
    expect(guideStep(at(6400))).toBe('dear')
    expect(guideStep(at(4200))).toBe('counter')
  })
})

describe('the line under the stamp', () => {
  it('compares the price paid with the player’s own estimate', () => {
    const s = atOffer()
    const valued = { ...s, inspect: { ...s.inspect!, estimate: 1000 } }
    expect(aftermath(resolved(valued, { outcome: 'bought', price: 600 }))?.tone).toBe('good')
    expect(aftermath(resolved(valued, { outcome: 'bought', price: 1200 }))?.tone).toBe('bad')
    expect(aftermath(resolved(valued, { outcome: 'pawned', price: 600 }))?.tone).toBe('plain')
    expect(aftermath(valued)).toBeNull()
  })
})

describe('the number pad', () => {
  it('starts a new number after an offer or a chip, and adds to one being typed', () => {
    expect(typeDigits('4200', '5', true)).toBe('5')
    expect(typeDigits('5', '000', false)).toBe('5000')
    expect(typeDigits('4200', '000', true)).toBe('4200')
    expect(typeDigits('', '0', false)).toBe('')
  })
})

describe('key moments', () => {
  it('reads a deal, a walk-out and a flaw from the state change', () => {
    const s = atOffer()
    const act: Action = { type: 'offer/acceptAsk' }
    expect(feelFor(s, { ...resolved(s, { outcome: 'bought' }), cash: s.cash - 600 }, act)).toEqual({ kind: 'deal', cash: -600 })
    expect(feelFor(s, resolved(s, { outcome: 'walked' }), act)).toEqual({ kind: 'walkout' })
    const finding = { polarity: 'negative', reveals: 'condition' }
    const flawed = { ...s, inspect: { ...s.inspect!, findings: [...s.inspect!.findings, finding] } } as unknown as GameState
    expect(feelFor(s, flawed, act)).toEqual({ kind: 'flaw' })
    expect(feelFor(s, s, act)).toBeNull()
    expect(feelFor(s, flawed, { type: 'store/replace' })).toBeNull()
  })
})

describe('sounds made in code', () => {
  it.each(MADE_SOUND_IDS)('%s is audible and never clips', (id) => {
    const peak = makeSamples(id, 44100).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    expect(peak).toBeGreaterThan(0.05)
    expect(peak).toBeLessThanOrEqual(1)
  })
})
