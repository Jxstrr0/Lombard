/**
 * The first-deal guide: one short card at a time while the player buys (or
 * passes on) their first item. It never presses anything itself: each card
 * waits for the real action, and the button it talks about gets a glow. Skip
 * puts it away for good on this phone; Settings › Show tips again brings it
 * back with the next seller. The shop clock is held while a card is up
 * (main.ts asks `holding`).
 *
 * guideStep is pure (tests/firstDeal.test.ts); Guide owns the card.
 */
import { t } from '../data/strings'
import { estimateRange } from '../game/inspect/available'
import type { GameState } from '../game/state'
import { createButton, el } from './components/button'

export const GUIDE_KEY = 'lombard.guide'

export type GuideStep = 'meet' | 'look' | 'more' | 'worth' | 'price' | 'bid' | 'counter' | 'dear' | 'bought' | 'pawned' | 'gone'

/** Which card fits this moment, or null when there is nothing to say. */
export function guideStep(s: GameState): GuideStep | null {
  const c = s.current
  if (!c || c.kind !== 'seller') return null
  switch (c.phase) {
    case 'present':
      return 'meet'
    case 'inspect':
      return (s.inspect?.findings.length ?? 0) === 0 ? 'look' : 'more'
    case 'offer':
      if (s.inspect?.estimate == null) return estimateRange(s) ? 'worth' : 'price'
      if (!s.haggle || s.haggle.history.length === 0) return 'bid'
      // Never point at Accept when it would cost more than they think it is worth.
      return s.haggle.ask > s.inspect.estimate ? 'dear' : 'counter'
    case 'resolved':
      return c.outcome === 'bought' ? 'bought' : c.outcome === 'pawned' ? 'pawned' : 'gone'
    default:
      return null
  }
}

type Saved = 'done' | 'again' | null

function read(): Saved {
  try {
    const v = localStorage.getItem(GUIDE_KEY)
    return v === 'done' || v === 'again' ? v : null
  } catch {
    return null
  }
}

function write(v: 'done' | 'again'): void {
  try {
    localStorage.setItem(GUIDE_KEY, v)
  } catch {
    // storage blocked: the guide may show again next visit
  }
}

export class Guide {
  readonly root: HTMLElement
  private readonly text: HTMLElement
  private readonly close: HTMLButtonElement
  private saved: Saved = read()
  private step: GuideStep | null = null

  constructor(private readonly mount: HTMLElement) {
    this.root = el('aside', 'guide-card')
    this.root.dataset.id = 'guide'
    this.root.setAttribute('role', 'status')
    this.root.hidden = true
    this.text = el('p', 'guide-text')
    this.close = createButton({ id: 'guide-skip', label: t('guide.skip'), variant: 'ghost', onPress: () => this.finish() })
    this.root.append(this.text, this.close)
    // What sits at the top of the screen moves down by the card's height, so it is never under it (feel.css).
    new ResizeObserver(() => {
      const h = this.root.offsetHeight
      this.mount.style.setProperty('--guide-h', h > 0 ? `${h + 8}px` : '0px')
    }).observe(this.root)
  }

  /** A card is up and the deal is still open: the shop clock waits. */
  get holding(): boolean {
    return this.step !== null && this.step !== 'bought' && this.step !== 'pawned' && this.step !== 'gone'
  }

  /** Settings › Show tips again: the next seller gets the guide, whatever the day. */
  again(): void {
    this.saved = 'again'
    write('again')
  }

  /** Back on the title screen. */
  hide(): void {
    this.show(null)
  }

  /** `visible` false: the title, a sheet or a customer still walking in covers the moment. */
  render(state: GameState, visible: boolean): void {
    // Only a new career's first day teaches by itself; an old career is left alone.
    const wanted = this.saved === 'again' || (this.saved === null && state.calendar.day === 1)
    const step = wanted && visible ? guideStep(state) : null
    // The visit the guide was teaching is over: it has done its job.
    if (this.wasOver() && state.current?.phase !== 'resolved') return this.finish()
    if (step !== this.step) this.show(step)
  }

  private wasOver(): boolean {
    return this.step === 'bought' || this.step === 'pawned' || this.step === 'gone'
  }

  private finish(): void {
    this.saved = 'done'
    write('done')
    this.show(null)
  }

  /** The step on the mount lights up the button the card talks about (feel.css). */
  private show(step: GuideStep | null): void {
    this.step = step
    this.root.hidden = step === null
    if (step) this.text.textContent = t(`guide.${step}`)
    // The first item tip sits just above the tool panel, which grows with the text size.
    const panel = step === 'look' ? this.mount.querySelector<HTMLElement>('.inspect-panel') : null
    if (panel) this.mount.style.setProperty('--panel-h', `${panel.offsetHeight}px`)
    if (step) this.mount.dataset.guide = step
    else delete this.mount.dataset.guide
  }
}
