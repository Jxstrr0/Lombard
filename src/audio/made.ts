/**
 * Short sounds made in code, so they add nothing to the download: a low knock
 * when you find a flaw, two falling knocks for a fake, a small tick for their
 * counter offer and a dull drop when somebody walks out. Mono samples, drawn
 * once when sound starts (engine.ts).
 */
import type { MadeSoundId } from '../data/audio'

/** [start s, length s, from Hz, to Hz, level] */
type Knock = readonly [number, number, number, number, number]

const RECIPES: Record<MadeSoundId, readonly Knock[]> = {
  find_flaw: [[0, 0.22, 330, 180, 0.8]],
  find_fake: [
    [0, 0.24, 300, 170, 0.8],
    [0.16, 0.5, 200, 82, 1],
  ],
  counter_tick: [[0, 0.09, 620, 480, 0.6]],
  walk_out: [[0, 0.55, 150, 55, 1]],
}

export function makeSamples(id: MadeSoundId, rate: number): Float32Array<ArrayBuffer> {
  const knocks = RECIPES[id]
  const seconds = Math.max(...knocks.map(([at, len]) => at + len))
  const out = new Float32Array(Math.ceil(seconds * rate))
  for (const [at, len, from, to, level] of knocks) {
    const start = Math.floor(at * rate)
    const n = Math.floor(len * rate)
    let phase = 0
    for (let i = 0; i < n && start + i < out.length; i++) {
      const k = i / n
      phase += (2 * Math.PI * from * (to / from) ** k) / rate
      // Quick in (3 ms, no click), then dying away to nothing; an overtone gives it a wooden edge.
      const env = Math.min(1, i / (0.003 * rate)) * (1 - k) ** 3
      out[start + i]! += level * env * (0.8 * Math.sin(phase) + 0.2 * Math.sin(2.7 * phase))
    }
  }
  return out
}
