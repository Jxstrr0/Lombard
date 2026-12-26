import { describe, expect, it } from 'vitest'
import { otherCash } from '../src/game/economy/charge'
import type { DaySummary, Finding } from '../src/game/types'
import { displayOrder } from '../src/ui/components/findings'

const finding = (id: string, polarity: Finding['polarity']): Finding => ({ id, tool: 'loupe', text: id, polarity, weight: 0.5 }) as Finding

describe('finding cards', () => {
  it('a concern goes in front of the good news it came with (1.15.1.0)', () => {
    const list = [finding('scuffs', 'negative'), finding('weave', 'positive')]
    expect(displayOrder(list, 0).map((f) => f.id)).toEqual(['scuffs', 'weave'])
    // The saved list keeps its order.
    expect(list.map((f) => f.id)).toEqual(['scuffs', 'weave'])
  })

  it('the latest tool use still comes before older findings, good or bad', () => {
    const list = [finding('old-crack', 'negative'), finding('weight', 'neutral'), finding('stamp', 'positive')]
    expect(displayOrder(list, 1).map((f) => f.id)).toEqual(['stamp', 'weight', 'old-crack'])
    expect(displayOrder(list, 3).map((f) => f.id)).toEqual(['stamp', 'weight', 'old-crack'])
  })
})

describe('the day-end receipt', () => {
  const day: DaySummary = { day: 3, openingCash: 24_000, closingCash: 24_000, bought: 1, spent: 5_000, sold: 1, earned: 9_000, walkouts: 0, expenses: 1_000, loaned: 6_000, redeemed: 3_000 }

  it('has nothing left over on an ordinary day, and names what story money moved (1.15.1.0)', () => {
    expect(otherCash(day)).toBe(0)
    expect(otherCash({ ...day, closingCash: 18_000 })).toBe(-6_000)
    expect(otherCash({ ...day, closingCash: 39_000 })).toBe(15_000)
  })
})
