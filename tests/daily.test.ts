/** Five at the counter: the day, its fairness, the house, and the record kept on the phone. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { tuning } from '../src/data/tuning'
import { reducer, type Action } from '../src/game/actions'
import { createDaily, dailyDone, dailyNumber, dailyRows, dailyScore, isDayKey, replayDaily, shiftDay } from '../src/game/daily'
import type { GameState } from '../src/game/state'
import { dailyStreak, finishDay, keepRun, loadDaily, shareText, tidyDaily, todayKey } from '../src/persist/daily'

const DAY = tuning.daily.firstDay
const play = (s: GameState, ...actions: Action[]) => actions.reduce(reducer, s)
const passOne: Action[] = [{ type: 'counter/next' }, { type: 'counter/pass' }, { type: 'counter/dismiss' }]
/** One seller, looked over and offered on: every roll a visit makes. */
const dealOne: Action[] = [
  { type: 'counter/inspect' },
  { type: 'inspect/useTool', tool: 'loupe' },
  { type: 'inspect/useTool', tool: 'scale' },
  { type: 'inspect/done' },
  { type: 'offer/make', amount: 900, approach: 'straight' },
  { type: 'offer/make', amount: 1_500, approach: 'sympathy' },
]

describe('the day', () => {
  it('numbers days from the first one, and nothing before it', () => {
    expect(dailyNumber(DAY)).toBe(1)
    expect(dailyNumber(shiftDay(DAY, 7))).toBe(8)
    expect(dailyNumber(shiftDay(DAY, -1))).toBe(0)
    expect(isDayKey('2027-02-30')).toBe(false)
    expect(todayKey(new Date(2027, 0, 5, 0, 1))).toBe('2027-01-05')
  })

  it('is the same for everyone, and different the next day', () => {
    expect(createDaily(DAY)).toEqual(createDaily(DAY))
    const names = (k: string) => createDaily(k).state.queue.map((v) => v.customer.name + v.item?.defId)
    expect(names(DAY)).not.toEqual(names(shiftDay(DAY, 1)))
  })

  it('always has five sellers, something to catch and something worth buying', () => {
    for (let i = 0; i < 400; i++) {
      const { state, house } = createDaily(shiftDay(DAY, i))
      expect(state.queue).toHaveLength(5)
      expect(state.queue.every((v) => v.kind === 'seller' && v.wants === 'sell')).toBe(true)
      expect(state.queue.some((v) => v.item?.authenticity !== 'genuine')).toBe(true)
      expect(new Set(state.queue.map((v) => v.item?.defId)).size).toBe(5)
      expect(house).toBeGreaterThanOrEqual(tuning.daily.minHouse)
      expect(house).toBeLessThanOrEqual(tuning.daily.maxHouse)
    }
  })

  it('gives the later sellers the same luck however the first one went', () => {
    for (let i = 0; i < 20; i++) {
      const { state } = createDaily(shiftDay(DAY, i))
      const passed = play(state, ...passOne, { type: 'counter/next' })
      const busy = play(state, { type: 'counter/next' }, ...dealOne, { type: 'counter/pass' }, { type: 'counter/dismiss' }, { type: 'counter/next' })
      expect(busy.current?.visitId).toBe(passed.current?.visitId)
      const a = play(passed, ...dealOne)
      const b = play(busy, ...dealOne)
      expect([b.current?.line, b.haggle, b.inspect]).toEqual([a.current?.line, a.haggle, a.inspect])
      expect(b.queue.map((v) => v.item)).toEqual(a.queue.map((v) => v.item))
    }
  })

  it('waits behind its card, and nobody gives up waiting', () => {
    const { state } = createDaily(DAY)
    expect(reducer(state, { type: 'time/tick', seconds: 60 })).toBe(state)
    const open = play(state, { type: 'news/dismiss' }, { type: 'time/tick', seconds: 5 })
    expect(open.current?.visitId).toBe(state.queue[0]!.visitId)
    expect(play(open, { type: 'time/tick', seconds: 100_000 }).queue).toHaveLength(4)
  })

  it('scores real value less what was paid', () => {
    const { state } = createDaily(DAY)
    let s = state
    const [first] = state.queue
    s = play(s, { type: 'counter/next' }, { type: 'counter/inspect' }, { type: 'inspect/done' }, { type: 'offer/make', amount: 1, approach: 'straight' })
    s = play(s, { type: 'offer/acceptAsk' }, { type: 'counter/dismiss' })
    for (let i = 0; i < 5; i++) s = play(s, ...passOne)
    expect(dailyDone(s)).toBe(true)
    const rows = dailyRows(state, s)
    expect(rows).toHaveLength(5)
    expect(rows.slice(1).every((r) => r.paid === null)).toBe(true)
    expect(rows[0]!.worth).toBe(first!.item!.trueValue)
    expect(dailyScore(s)).toBe(rows[0]!.paid === null ? 0 : rows[0]!.worth - rows[0]!.paid)
  })
})

describe('coming back to it', () => {
  it('plays the kept actions to the same place, ticks or no ticks', () => {
    const { state } = createDaily(DAY)
    const done: Action[] = [...dealOne, { type: 'counter/pass' }, { type: 'counter/dismiss' }, { type: 'counter/inspect' }]
    let live = play(state, { type: 'news/dismiss' })
    const kept: Action[] = []
    for (const a of done) {
      if (!live.current) live = play(live, { type: 'time/tick', seconds: 30 })
      const next = reducer(live, a)
      if (next !== live) kept.push(a)
      live = reducer(next, { type: 'time/tick', seconds: 1 })
    }
    const back = replayDaily(state, kept)
    expect(back.current?.visitId).toBe(live.current?.visitId)
    expect([back.cash, back.inventory, back.current?.phase, back.meta.rng]).toEqual([live.cash, live.inventory, live.current?.phase, live.meta.rng])
  })

  it('plays a whole haggled day back exactly, proof and all', () => {
    for (let i = 0; i < 40; i++) {
      const { state } = createDaily(shiftDay(DAY, i))
      let live = play(state, { type: 'news/dismiss' })
      const kept: Action[] = []
      const act = (a: Action) => {
        const next = reducer(live, a)
        if (next !== live) kept.push(a)
        live = next
      }
      while (!dailyDone(live)) {
        if (!live.current) live = reducer(live, { type: 'counter/next' })
        for (const a of dealOne.slice(0, 4)) act(a)
        const proof = live.inspect?.findings.find((f) => f.polarity === 'negative')
        if (proof) act({ type: 'offer/make', amount: 2_000, approach: 'evidence', evidenceId: proof.id })
        act({ type: 'offer/make', amount: 4_000, approach: 'straight' })
        act({ type: 'offer/acceptAsk' })
        act({ type: 'counter/pass' })
        act({ type: 'counter/dismiss' })
      }
      const back = replayDaily(state, tidyDaily({ run: { key: DAY, actions: JSON.parse(JSON.stringify(kept)) } }).run!.actions)
      expect(back.paid).toEqual(live.paid)
      expect(dailyScore(back)).toBe(dailyScore(live))
    }
  })

  // Kelbo, Dec 26, 2026: each fact works once in careers only. The day must score as it did, for everyone.
  it('a second weighing still counts as new proof, unlike in a career, and a try under way replays the same', () => {
    let worked = 0
    for (let i = 0; i < 60; i++) {
      const { state } = createDaily(shiftDay(DAY, i))
      const kept: Action[] = []
      let live = play(state, { type: 'news/dismiss' })
      const act = (a: Action) => {
        const next = reducer(live, a)
        if (next !== live) kept.push(a)
        live = next
      }
      for (let n = 0; n < 5; n++) {
        live = play(live, { type: 'counter/next' })
        act({ type: 'counter/inspect' })
        for (let k = 0; k < 3; k++) act({ type: 'inspect/useTool', tool: 'scale' })
        act({ type: 'inspect/done' })
        const proof = live.inspect!.findings.filter((f) => f.polarity === 'negative' && (!f.tellId || f.tellId === '@weight'))
        for (const [k, f] of proof.entries()) {
          if (live.current?.phase !== 'offer') break
          const before = live
          const offer: Action = { type: 'offer/make', amount: 2_000, approach: 'evidence', evidenceId: f.id }
          act(offer)
          if (k === 0) continue
          // The same moment in a career: nothing but irritation.
          const { daily: _, ...career } = before
          expect(reducer(career, offer).haggle!.floor).toBe(before.haggle!.floor)
          if (live.haggle!.floor < before.haggle!.floor) worked++
        }
        act({ type: 'counter/pass' })
        act({ type: 'counter/dismiss' })
      }
      const back = replayDaily(state, tidyDaily({ run: { key: DAY, actions: JSON.parse(JSON.stringify(kept)) } }).run!.actions)
      expect(back.paid).toEqual(live.paid)
      expect(back.cash).toBe(live.cash)
    }
    expect(worked).toBeGreaterThan(20)
  })

  it('starts over on a record that no longer fits', () => {
    const { state } = createDaily(DAY)
    expect(replayDaily(state, [{ type: 'offer/acceptAsk' }])).toBe(state)
    expect(replayDaily(state, [{ type: 'day/close' }])).toBe(state)
    expect(replayDaily(state, [{ type: 'counter/inspect' }, { type: 'inspect/useTool', tool: 'hammer' as never }])).toBe(state)
  })
})

describe('the record on the phone', () => {
  beforeEach(() => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
  })

  it('keeps the first result only, and clears the try under way', () => {
    keepRun(DAY, [{ type: 'counter/inspect' }])
    expect(loadDaily().run?.actions).toEqual([{ type: 'counter/inspect' }])
    finishDay(DAY, { score: 5_000, house: 4_000 })
    finishDay(DAY, { score: 9_000, house: 4_000 })
    keepRun(DAY, [{ type: 'counter/inspect' }])
    expect(loadDaily()).toEqual({ days: { [DAY]: { score: 5_000, house: 4_000 } }, run: null })
  })

  it('counts a streak through yesterday, and stops at a gap', () => {
    for (const i of [0, 2, 3]) finishDay(shiftDay(DAY, i), { score: 1, house: 4_000 })
    expect(dailyStreak(loadDaily(), shiftDay(DAY, 3))).toBe(2)
    expect(dailyStreak(loadDaily(), shiftDay(DAY, 4))).toBe(2)
    expect(dailyStreak(loadDaily(), shiftDay(DAY, 5))).toBe(0)
  })

  it('shares the number, the result and the address', () => {
    finishDay(DAY, { score: -1_200, house: 4_000 })
    expect(shareText(loadDaily(), DAY)).toBe(
      'Lombard · Five at the counter #1\n−1,200 ₽ (the house made 4,000 ₽)\n⬜⬜⬜⬜⬜⬜🟥 streak 1\nhttps://lombard.longlight.games/',
    )
  })

  it('survives anything in storage', () => {
    const empty = { days: {}, run: null }
    for (const bad of [null, 7, 'x', [], { days: 3, run: 4 }, { days: { '2020-01-01': { score: 1, house: 1 }, [DAY]: { score: 'x', house: 1 } }, run: { key: DAY, actions: [{ type: 'day/close' }] } }]) {
      expect(tidyDaily(bad)).toEqual(empty)
    }
    localStorage.setItem('lombard.daily', '{broken')
    expect(loadDaily()).toEqual(empty)
    expect(tidyDaily(JSON.parse(`{"days":{"__proto__":{"score":1,"house":1}}}`))).toEqual(empty)
  })
})
