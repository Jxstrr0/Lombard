/**
 * How the key moments land: a flaw found, their counter, the deal, a walk-out.
 * feelFor (game/moments.ts) names the moment; Feel plays it as a short shake, a colour wash, the cash change by the till and a
 * phone buzz, sized to the moment. Reduced motion drops the shake and the wash;
 * Sound off drops the buzz. Nothing here changes the game. Sounds are in
 * src/audio/cues.ts.
 */
import type { FeelKind, Moment } from '../game/moments'
import { el } from './components/button'
import { signedRub } from './format'

/** Vibration patterns, milliseconds (Android; an iPhone has none to give). */
const BUZZ: Record<FeelKind, number[]> = {
  flaw: [18],
  fake: [30, 50, 45],
  counter: [14],
  deal: [55],
  walkout: [90],
}

export class Feel {
  private readonly wash = el('div', 'feel-wash')

  constructor(private readonly mount: HTMLElement) {
    this.wash.setAttribute('aria-hidden', 'true')
    mount.append(this.wash)
  }

  play(m: Moment | null, opts: { sound: boolean; reduceMotion: boolean }): void {
    if (!m) return
    if (opts.sound) {
      try {
        navigator.vibrate?.(BUZZ[m.kind])
      } catch {
        // some browsers refuse without a tap
      }
    }
    if (m.cash !== undefined) this.cashPop(m.cash)
    if (opts.reduceMotion) return
    this.wash.dataset.kind = m.kind
    this.restart(this.wash, 'is-on')
    if (m.kind !== 'counter' && m.kind !== 'flaw') this.restart(this.mount, m.kind === 'deal' ? 'feel-thump' : 'feel-shake')
  }

  private cashPop(amount: number): void {
    const pop = el('span', `cash-pop ${amount > 0 ? 'is-in' : 'is-out'}`, signedRub(amount))
    pop.setAttribute('aria-hidden', 'true')
    this.mount.append(pop)
    window.setTimeout(() => pop.remove(), 1700)
  }

  /** Play a CSS animation class from its start, even when it is still running. */
  private restart(node: HTMLElement, cls: string): void {
    this.mount.classList.remove('feel-shake', 'feel-thump')
    node.classList.remove(cls)
    void node.offsetWidth
    node.classList.add(cls)
  }
}
