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
/**
 * What a second is judged against. Full speed is a 60 Hz screen's, as Auto judges it (MIN_FPS). The two caps are
 * a touch under their own rate: a frame can only land when the screen refreshes, so a 75 Hz screen that keeps up
 * perfectly draws a quiet shop 25 times a second, not 30, and that is still smooth.
 */
const TARGET: Record<Pace, number> = { full: 60, idle: 29, covered: 14.5 }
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

  /** The pace the last drawn frame was drawn at. */
  get drew(): Pace {
    return this.was
  }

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

export type Smooth = 'smooth' | 'okay' | 'slow'
/** A gap this long between drawn frames is the page being away (another tab, the phone locked), not the frame rate. */
const AWAY_MS = 1000
/** Fewer seconds of play than this say nothing. */
const MIN_SECONDS = 5
/** A visit's seconds are kept up to this many (over five hours), then the count stops. */
const MAX_SECONDS = 20000

/**
 * How smoothly the shop ran, as one word for the anonymous play counts (1.16.1.0): "smooth", "okay" or
 * "slow". It only counts frames the game drew anyway (main.ts calls `frame` from the draw loop, during
 * play), and judges each second against what the pacer was trying to draw then, so the 30 a second of a
 * quiet shop or the 15 behind the ledger is never called slow. Pure: no DOM, no clock of its own.
 */
export class Smoothness {
  private last = -Infinity
  private frames = 0
  private ms = 0
  /** Frames the paces in this second asked for. */
  private wanted = 0
  /** One number a second of play: frames drawn over frames wanted. */
  private seconds: number[] = []

  /** A frame was drawn at `now` (ms), at this pace. */
  frame(now: number, pace: Pace): void {
    const gap = now - this.last
    this.last = now
    if (gap <= 0 || gap > AWAY_MS || this.seconds.length >= MAX_SECONDS) return
    this.frames++
    this.ms += gap
    this.wanted += (gap / 1000) * TARGET[pace]
    if (this.ms < 1000) return
    this.seconds.push(this.frames / this.wanted)
    this.frames = this.ms = this.wanted = 0
  }

  /** Play stopped (the title, a hidden page): the next frame starts a new count, and the part second is dropped. */
  rest(): void {
    this.last = -Infinity
    this.frames = this.ms = this.wanted = 0
  }

  /** How many seconds have been counted: pass it back as `from` to judge only what came after. */
  get mark(): number {
    return this.seconds.length
  }

  /** The middle second since `from`: smooth at 85% of the target rate or more, okay from 55%, slow under. Nothing under five seconds. */
  word(from = 0): Smooth | undefined {
    const s = this.seconds.slice(from).sort((a, b) => a - b)
    if (s.length < MIN_SECONDS) return undefined
    const mid = s.length >> 1
    const share = s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
    return share >= 0.85 ? 'smooth' : share >= 0.55 ? 'okay' : 'slow'
  }
}
