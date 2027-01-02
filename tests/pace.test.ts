import { describe, expect, it } from 'vitest'
import { FramePacer, type PaceInput } from '../src/render/pace'

const QUIET: PaceInput = { measured: true, moving: false, covered: false }

/** Frames drawn in `seconds` on a screen of `hz`, starting at `from` ms. */
function drawn(p: FramePacer, on: PaceInput, hz = 60, seconds = 2, from = 10_000): number {
  let n = 0
  for (let i = 0; i < hz * seconds; i++) if (p.due(from + (i * 1000) / hz, on)) n++
  return n / seconds
}

describe('frame pacing', () => {
  it('draws every frame until Auto has measured the phone, and while someone walks', () => {
    expect(drawn(new FramePacer(), { ...QUIET, measured: false })).toBe(60)
    expect(drawn(new FramePacer(), { ...QUIET, moving: true })).toBe(60)
  })

  it('halves the work when nothing is happening, and quarters it under a sheet, whoever is walking', () => {
    expect(drawn(new FramePacer(), QUIET)).toBe(30)
    expect(drawn(new FramePacer(), { ...QUIET, covered: true, moving: true })).toBe(15)
  })

  it('keeps the same pace on a fast screen', () => {
    expect(drawn(new FramePacer(), QUIET, 120)).toBe(30)
    expect(drawn(new FramePacer(), { ...QUIET, covered: true }, 120)).toBe(15)
  })

  it('goes to full speed at once on a touch, then settles', () => {
    const p = new FramePacer()
    drawn(p, QUIET)
    p.stir(12_000)
    expect(drawn(p, QUIET, 60, 1, 12_000)).toBe(60)
    expect(drawn(p, QUIET, 60, 2, 14_000)).toBe(30)
  })

  it('only full-speed frames count as a measure of the phone', () => {
    const p = new FramePacer()
    p.due(0, { ...QUIET, covered: true })
    expect(p.steady).toBe(false)
    p.stir(10)
    expect(p.due(10, QUIET)).toBe(true)
    expect(p.steady).toBe(false)
    p.due(27, QUIET)
    expect(p.steady).toBe(true)
  })
})
