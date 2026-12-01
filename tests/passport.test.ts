// The Longlight Passport stamp (persist/passport.ts): headline numbers from the career, never the
// shop name, and a stamp the Passport's rules accept (the kit's makeStamp returns null otherwise).
import { describe, expect, it } from 'vitest'
import { createInitialState } from '../src/game/state'
import { careerStamp } from '../src/persist/passport'

describe('Longlight Passport stamp', () => {
  it('nothing until the shop has opened', () => {
    const s = createInitialState(1, 'c1')
    s.meta.intro = true
    expect(careerStamp(s)).toBeNull()
    expect(careerStamp(null)).toBeNull()
  })

  it('numbers from the career, no shop name, an ending marks a finished career', () => {
    const s = createInitialState(1, 'c1')
    s.meta.intro = false
    s.shop.name = 'Uncle Pasha'
    s.calendar.day = 12
    s.stats.itemsBought = 30
    s.stats.itemsSold = 21
    s.stats.bestDeal = 4500.7
    const a = careerStamp(s)!
    expect(a.game).toBe('lombard')
    const v = Object.fromEntries(a.stats.map((x) => [x.id, x.value]))
    expect(v).toMatchObject({ days: 12, bought: 30, sold: 21, best_flip: 4500 })
    expect(JSON.stringify(a)).not.toContain('Pasha')
    expect(a.flags ?? []).not.toContain('career_complete')
    s.career.end = { kind: 'retired', day: 12 }
    expect(careerStamp(s)!.flags).toContain('career_complete')
  })
})
