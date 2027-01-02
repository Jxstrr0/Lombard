/**
 * How often the 3D shop is drawn, to spare the phone's battery (1.16.0.0). Drawing is by far the most
 * work the game does, and most of the time the shop barely moves: full speed is for when it does.
 *
 *   full     every frame the screen gives: a finger on the 3D view, someone walking, the view changing,
 *            and the first seconds, while Auto measures the phone.
 *   idle     30 a second: nobody is touching it, only the small life of the shop moves.
 *   covered  15 a second: the ledger, the paper, Settings or the shop sheet lies over it.
 *
 * Pure (no DOM, no three): main.ts says what is going on and asks `due` once per screen frame.
 */
export type Pace = 'full' | 'idle' | 'covered'

const FPS: Record<Exclude<Pace, 'full'>, number> = { idle: 30, covered: 15 }
/** Screen frames don't land exactly on time; a frame this close to due counts as due. */
const SLACK_MS = 4
/** Full speed after a touch on the view, a key or a move in the game: longer than any camera move or coasting turn. */
const LIVELY_MS = 1500

export interface PaceInput {
  /** Auto has measured this phone (render/perf.ts). Until then every frame is drawn, so it measures true. */
  measured: boolean
  /** Someone is walking across the shop. */
  moving: boolean
  covered: boolean
}

export class FramePacer {
  private livelyUntil = 0
  private last = -Infinity
  private was: Pace = 'full'
  /** The last drawn frame and the one before were both at full speed, so its time says how fast the phone is. */
  steady = false

  /** The player did something the 3D view answers, or the picture was wiped (a resize): draw the next frame for sure. */
  stir(now: number): void {
    this.livelyUntil = now + LIVELY_MS
    this.last = -Infinity
  }

  pace(now: number, on: PaceInput): Pace {
    if (!on.measured) return 'full'
    if (on.covered) return 'covered'
    return on.moving || now < this.livelyUntil ? 'full' : 'idle'
  }

  /** Draw this screen frame? */
  due(now: number, on: PaceInput): boolean {
    const pace = this.pace(now, on)
    if (pace !== 'full' && now - this.last < 1000 / FPS[pace] - SLACK_MS) return false
    this.steady = pace === 'full' && this.was === 'full'
    this.was = pace
    this.last = now
    return true
  }
}
