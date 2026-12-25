/**
 * Five at the counter (src/game/daily.ts): the card before the first seller, and the closing sheet
 * that says what everything was really worth. In between, the ordinary counter screens run the day.
 */
import { t } from '../../data/strings'
import { tuning } from '../../data/tuning'
import type { Action } from '../../game/actions'
import { dailyDone, dailyGrade, dailyNumber, dailyRows, dailyScore } from '../../game/daily'
import type { GameState } from '../../game/state'
import { dailyStreak, loadDaily, shareText } from '../../persist/daily'
import { createButton, el, setText } from '../components/button'
import { signedRub, rub } from '../format'

/** The day in play. `counts` false: practice, the first try already has its result. */
export interface DailyRun {
  key: string
  opening: GameState
  house: number
  counts: boolean
}

export interface DailyDeps {
  run(): DailyRun | null
  /** Plays today's five again, as practice. */
  again(): void
  leave(): void
}

export class DailyScreen {
  readonly root: HTMLElement
  private readonly body = el('div', 'daily-body')
  private readonly again: HTMLButtonElement
  private readonly share: HTMLButtonElement
  private readonly begin: HTMLButtonElement
  private readonly note: HTMLElement
  private shown = ''

  constructor(
    dispatch: (a: Action) => void,
    private readonly deps: DailyDeps,
  ) {
    const root = el('section', 'screen daily-screen')
    root.dataset.screen = 'daily'
    const card = el('article', 'daily-card menu')
    card.dataset.id = 'daily'
    this.note = el('p', 'daily-note')
    this.note.dataset.id = 'daily-note'
    this.note.setAttribute('role', 'status')
    this.begin = createButton({ id: 'daily-begin', label: t('daily.begin'), variant: 'primary', icon: 'door', onPress: () => dispatch({ type: 'news/dismiss' }) })
    this.share = createButton({ id: 'daily-share', label: t('daily.shareButton'), variant: 'primary', onPress: () => void this.shareResult() })
    this.again = createButton({ id: 'daily-again', label: t('daily.again'), onPress: () => deps.again() })
    const actions = el('div', 'actions daily-actions')
    actions.append(createButton({ id: 'daily-leave', label: t('common.mainMenu'), onPress: () => deps.leave() }), this.again, this.begin, this.share)
    card.append(this.body, this.note, actions)
    root.append(card)
    this.root = root
  }

  render(state: GameState): void {
    const run = this.deps.run()
    if (!run) return
    const done = dailyDone(state)
    const shown = `${run.key}:${run.counts}:${done}`
    if (shown === this.shown) return
    this.shown = shown
    setText(this.note, '')
    this.begin.hidden = done
    this.again.hidden = !done
    this.body.replaceChildren(
      el('p', 'daily-kicker', t('daily.kicker', { n: dailyNumber(run.key) })),
      el('h1', 'daily-name', t('daily.name')),
      ...(done ? this.result(run, state) : this.intro(run)),
    )
    this.share.hidden = !done || shareText(loadDaily(), run.key) === ''
    this.root.scrollTop = 0
  }

  private intro(run: DailyRun): HTMLElement[] {
    const rules = el('ul', 'daily-rules')
    for (const text of [
      t('daily.rule1', { count: tuning.daily.sellers, cash: rub(tuning.daily.cash) }),
      t('daily.rule2'),
      t('daily.rule3', { house: rub(run.house) }),
    ]) rules.append(el('li', '', text))
    return [rules, el('p', 'daily-first', run.counts ? t('daily.firstCounts') : t('daily.practice', { score: signedRub(loadDaily().days[run.key]?.score ?? 0) }))]
  }

  private result(run: DailyRun, state: GameState): HTMLElement[] {
    const score = dailyScore(state)
    const grade = dailyGrade(score, run.house)
    const total = el('div', `daily-total is-${grade}`)
    total.append(el('strong', 'daily-score', signedRub(score)), el('span', 'daily-grade', t(`daily.grade.${grade}`)))
    total.dataset.id = 'daily-score'
    const list = el('ol', 'daily-rows')
    for (const r of dailyRows(run.opening, state)) {
      const li = el('li', 'daily-row')
      const head = el('div', 'daily-row-head')
      head.append(el('span', 'daily-item', r.name))
      if (r.fake) head.append(el('span', 'daily-fake', t('daily.fake')))
      const line = el('div', 'daily-row-line')
      line.append(
        el('span', '', r.paid === null ? t('daily.passed', { worth: rub(r.worth) }) : t('daily.bought', { worth: rub(r.worth), paid: rub(r.paid) })),
        el('span', 'daily-diff', r.paid === null ? '' : signedRub(r.worth - r.paid)),
      )
      if (r.paid !== null) li.classList.add(r.worth >= r.paid ? 'is-good' : 'is-bad')
      li.append(head, line)
      list.append(li)
    }
    const log = loadDaily()
    return [
      total,
      el('p', 'daily-house', t('daily.house', { house: rub(run.house) })),
      list,
      el('p', 'daily-first', run.counts ? t('daily.streak', { count: dailyStreak(log, run.key) }) : t('daily.practice', { score: signedRub(log.days[run.key]?.score ?? 0) })),
    ]
  }

  private async shareResult(): Promise<void> {
    const run = this.deps.run()
    const text = run ? shareText(loadDaily(), run.key) : ''
    if (!text) return
    // A phone's share sheet; anywhere else the text goes to the clipboard.
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ text })
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      setText(this.note, t('daily.copied'))
    } catch {
      // No clipboard either: show it, so it can be copied by hand.
      setText(this.note, text)
    }
  }
}
