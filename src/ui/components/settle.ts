/**
 * The second half of a double tap (1.15.1.0). When a haggle round comes back, or a pad opens or
 * closes, new words and buttons land where the finger still is. For a moment after that, a press
 * that would spend a round or end the visit is ignored, so nothing is agreed to unread.
 */
const SETTLE_MS = 400

export class Settle {
  private until = 0

  /** The screen just changed under the finger. Counted from when it is drawn, which a slow phone does late. */
  start(): void {
    this.until = Infinity
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        this.until = performance.now() + SETTLE_MS
      }),
    )
  }

  /** True while presses should be ignored. */
  get on(): boolean {
    return performance.now() < this.until
  }

  /** `fn`, or nothing while the screen settles. */
  guard(fn: () => void): () => void {
    return () => {
      if (!this.on) fn()
    }
  }
}
