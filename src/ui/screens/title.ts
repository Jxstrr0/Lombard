/**
 * Title screen (M4, Longlight palette): shown at boot, before the shop.
 *
 * Continue (the most recently played slot), three career slots (play, start a
 * new career in an empty one, delete with an inline confirm), Load save code
 * into a chosen slot (overwrite confirm), Settings (device settings only), the
 * GDD §11 backup reminder and a plain link to the Longlight hub. The shop
 * renders dimmed behind it.
 *
 * The screen holds no career state of its own: main passes the slot list in
 * and does the storage work behind the callbacks.
 *
 * One start screen layout in every Longlight game (1.9.0.0, Kelbo, 8 Dec 2026): the brand,
 * one big button (Continue with where you are, or Open the shop on a first visit), the career
 * slots as Lombard's own part, then the row every game shares, Saves (with a dot for how safe
 * the careers are), Settings and Help, in that order, and the studio foot. Saves opens the
 * load sheet (save code, backup file, cloud); Help is a short how-the-shop-works sheet.
 *
 * M5: a slot whose career has ended shows its ending title; tapping it opens the
 * summary (main loads it; the ending screen takes over). It offers New career
 * (confirm, then the slot is overwritten) as well as Delete. Continue skips it.
 */
import type { PlainKey } from '../../data/strings'
import { t } from '../../data/strings'
import { decodeSaveCode, SaveCodeError } from '../../game/save/code'
import type { SlotNo, SlotView } from '../../game/save/slots'
import { mostRecentSlot } from '../../game/save/slots'
import type { CareerEndKind, GameState } from '../../game/state'
import { backupAgeText, backupReminderDue, lastBackupAt, readBackupFile } from '../../persist/safety'
import { createButton, el, setText } from '../components/button'
import { icons } from '../icons'
import { lastPlayedText, rub, signedRub } from '../format'
import { dailyNumber } from '../../game/daily'
import { dailyStreak, loadDaily, todayKey } from '../../persist/daily'
import { SIGN_IN_URL, isSupporter, onSupporter } from '../../persist/supporter'

export const HUB_URL = 'https://longlight.games/games.html'
/** The studio's tip page: the Support Longlight link on the career's final ledger and in Settings. */
export const SUPPORT_URL = 'https://longlight.games/support.html'

/**
 * The quiet Support Longlight link (a studio piece, in Longlight's purple).
 * It opens the studio's tip page in a new tab, so the game stays where it is.
 */
export function supportLink(id: string): HTMLAnchorElement {
  const a = el('a', 'support-link', t('common.support'))
  a.href = SUPPORT_URL
  a.target = '_blank'
  a.rel = 'noopener'
  a.dataset.id = id
  return a
}

/** The thank-you badge, there only for a Longlight Supporter (the title's foot and the line below). */
function supporterBadge(): HTMLElement {
  const badge = el('p', 'supporter-badge', t('supporter.badge'))
  const show = (yes: boolean): void => {
    badge.hidden = !yes
  }
  show(isSupporter())
  onSupporter(show)
  return badge
}

/**
 * The Longlight Supporter line (a studio piece, persist/supporter.ts): a thank-you badge for a
 * Supporter, or a quiet sign-in link, over a thanks line for everyone. Keeps itself up to date.
 * Self-contained, so it can move into a shared menu later.
 */
export function supporterLine(id: string): HTMLElement {
  const box = el('div', 'supporter-line')
  box.dataset.id = id
  const link = el('a', 'support-link supporter-signin', t('supporter.signIn'))
  link.href = SIGN_IN_URL
  link.target = '_blank'
  link.rel = 'noopener'
  const thanks = el('p', 'supporter-thanks', t('supporter.thanks'))
  const show = (yes: boolean): void => {
    link.hidden = yes
  }
  show(isSupporter())
  onSupporter(show)
  box.append(supporterBadge(), link, thanks)
  return box
}

export interface TitleDeps {
  play(slot: SlotNo): void
  newCareer(slot: SlotNo): void
  deleteSlot(slot: SlotNo): void
  loadCode(state: GameState, slot: SlotNo): void
  /** The slots could not be read: read them again. */
  retry(): void
  /** The slots could not be read: a new career that is never saved, so a phone with no storage can still play. */
  playUnsaved(): void
  openSettings(): void
  /** Five at the counter: opens today's five, or carries on with them. */
  playDaily(): void
  /**
   * How many places the careers are kept, the same count as Settings' Saves card: this phone,
   * a backup code in the last 30 days, a working cloud copy. Drives the dot on Saves.
   */
  savePlaces(): number
}

const END_LABEL: Record<CareerEndKind, PlainKey> = {
  retired: 'title.end.retired',
  evicted: 'title.end.evicted',
  raided: 'title.end.raided',
  pushedOut: 'title.end.pushedOut',
}

function shopLabel(c: NonNullable<SlotView['career']>): string {
  return c.intro ? t('title.newShop') : c.shopName
}

export class TitleScreen {
  private readonly dailyBtn: HTMLButtonElement
  private readonly dailySub: HTMLElement
  readonly root: HTMLElement
  private slots: SlotView[] = []
  private readonly continueBtn: HTMLButtonElement
  private readonly continueLabel: HTMLElement
  private readonly continueSub: HTMLElement
  private readonly savesBtn: HTMLButtonElement
  private readonly savesDot: HTMLElement
  private readonly helpRoot: HTMLElement
  private readonly reminder: HTMLElement
  private readonly list: HTMLElement
  private readonly unsavedBtn: HTMLButtonElement
  private readonly busy = new Set<SlotNo>()
  /** Slot whose delete (or, for an ended career, new career) confirm is open. */
  private confirm: { slot: SlotNo; what: 'delete' | 'new' } | null = null
  // load sheet
  private readonly loadRoot: HTMLElement
  private readonly loadSheet: HTMLElement
  private readonly loadInput: HTMLTextAreaElement
  private readonly loadError: HTMLElement
  private readonly fileInput: HTMLInputElement
  private readonly pick: HTMLElement
  private readonly pickText: HTMLElement
  private readonly pickSlots: HTMLElement
  private readonly replace: HTMLElement
  private readonly replaceText: HTMLElement
  private pending: GameState | null = null
  private pendingSlot: SlotNo | null = null

  constructor(private readonly deps: TitleDeps) {
    const root = el('section', 'screen title-screen menu')
    root.dataset.screen = 'title'
    const scroll = el('div', 'title-scroll')
    const inner = el('div', 'title-inner')

    // --- brand
    const brand = el('header', 'title-brand')
    brand.append(
      el('h1', 'title-name', t('title.name')),
      el('span', 'title-cyr', t('common.cyrCity')),
      el('p', 'title-tag', t('title.tag')),
    )

    // --- continue
    const cont = el('button', 'btn btn-primary title-continue')
    cont.type = 'button'
    cont.dataset.id = 'title-continue'
    this.continueLabel = el('span', 'title-continue-label', t('title.continue'))
    this.continueSub = el('span', 'title-continue-sub')
    cont.append(this.continueLabel, this.continueSub)
    cont.addEventListener('click', () => {
      if (this.unread) return this.deps.retry()
      const s = mostRecentSlot(this.slots, true)
      if (s) return this.deps.play(s.slot)
      // A first visit (or only ended careers): a new career in the first empty slot.
      const free = this.slots.find((v) => !v.career && !v.damaged)
      if (free) this.once(free.slot, () => this.deps.newCareer(free.slot))
    })
    this.continueBtn = cont

    this.reminder = el('p', 'title-reminder')
    this.reminder.dataset.id = 'title-reminder'
    this.reminder.setAttribute('role', 'status')
    this.reminder.hidden = true

    // --- the daily, Lombard's own extra (screens/daily.ts)
    this.dailyBtn = el('button', 'btn title-daily')
    this.dailyBtn.type = 'button'
    this.dailyBtn.dataset.id = 'title-daily'
    this.dailySub = el('span', 'title-daily-sub')
    this.dailyBtn.append(el('span', 'title-daily-label', t('daily.name')), this.dailySub)
    this.dailyBtn.addEventListener('click', () => this.deps.playDaily())

    // --- careers
    const careers = el('div', 'title-careers')
    careers.append(el('h2', 'title-h', t('title.careers')))
    this.list = el('ul', 'title-slots')
    this.unsavedBtn = createButton({ id: 'title-unsaved', label: t('title.playUnsaved'), variant: 'ghost', onPress: () => this.deps.playUnsaved() })
    this.unsavedBtn.hidden = true
    careers.append(this.list, this.unsavedBtn)

    // --- the row every Longlight game shares: Saves, Settings, Help, always in that order
    const shared = el('nav', 'title-shared')
    shared.setAttribute('aria-label', t('title.saves') + ', ' + t('common.settings') + ', ' + t('title.help'))
    this.savesBtn = createButton({ id: 'title-saves', label: t('title.saves'), icon: 'saves', variant: 'ghost', className: 'title-sharedbtn', onPress: () => this.openLoad() })
    this.savesDot = el('span', 'title-dot')
    this.savesDot.hidden = true
    this.savesDot.setAttribute('aria-hidden', 'true')
    this.savesBtn.append(this.savesDot)
    shared.append(
      this.savesBtn,
      createButton({ id: 'title-settings', label: t('common.settings'), icon: 'sliders', variant: 'ghost', className: 'title-sharedbtn', onPress: () => this.deps.openSettings() }),
      createButton({ id: 'title-help', label: t('title.help'), icon: 'help', variant: 'ghost', className: 'title-sharedbtn', onPress: () => this.openHelp() }),
    )

    const foot = el('footer', 'title-foot')
    // One studio line: the whole of it is the link to longlight.games. Made in Canada (Kelbo, 17 Dec 2026).
    const hub = el('a', 'title-hub')
    hub.href = HUB_URL
    hub.target = '_blank'
    hub.rel = 'noopener'
    hub.dataset.id = 'title-hub'
    hub.append(t('title.made'), mapleLeaf(), t('title.version', { version: __GAME_VERSION__ }))
    foot.append(supporterBadge(), hub)

    inner.append(brand, cont, this.dailyBtn, this.reminder, careers, shared, foot)
    scroll.append(inner)
    root.append(scroll)

    // --- help sheet: four steps of how the shop works
    const helpRoot = el('div', 'overlay title-load-overlay')
    helpRoot.hidden = true
    helpRoot.addEventListener('click', (e) => {
      if (e.target === helpRoot) helpRoot.hidden = true
    })
    const helpSheet = el('section', 'sheet menu settings title-help')
    helpSheet.dataset.id = 'title-help-sheet'
    helpSheet.setAttribute('role', 'dialog')
    helpSheet.setAttribute('aria-modal', 'true')
    helpSheet.setAttribute('aria-label', t('title.helpHead'))
    const helpHead = el('div', 'sheet-head')
    helpHead.append(
      el('h2', '', t('title.helpHead')),
      createButton({ id: 'title-help-close', label: '', icon: 'close', variant: 'ghost', ariaLabel: t('common.close'), onPress: () => (helpRoot.hidden = true) }),
    )
    const steps = el('ol', 'title-help-steps')
    for (const k of ['title.help1', 'title.help2', 'title.help3', 'title.help4'] as const) steps.append(el('li', '', t(k)))
    const helpSec = el('div', 'settings-section')
    helpSec.append(steps, el('p', 'settings-text', t('title.helpMore')))
    helpSheet.append(helpHead, helpSec)
    helpRoot.append(helpSheet)
    this.helpRoot = helpRoot
    root.append(helpRoot)

    // --- load save code sheet
    const loadRoot = el('div', 'overlay title-load-overlay')
    loadRoot.hidden = true
    loadRoot.addEventListener('click', (e) => {
      if (e.target === loadRoot) this.closeLoad()
    })
    const sheet = el('section', 'sheet menu settings title-load')
    sheet.dataset.id = 'title-load-sheet'
    sheet.setAttribute('role', 'dialog')
    sheet.setAttribute('aria-modal', 'true')
    sheet.setAttribute('aria-label', t('title.saves'))
    const head = el('div', 'sheet-head')
    head.append(
      el('h2', '', t('title.saves')),
      createButton({ id: 'title-load-close', label: '', icon: 'close', variant: 'ghost', ariaLabel: t('common.close'), onPress: () => this.closeLoad() }),
    )
    const sec = el('div', 'settings-section')
    sec.append(el('h3', '', t('title.loadHead')), el('p', 'settings-text', t('title.loadText')))
    this.loadInput = el('textarea', 'code-box')
    this.loadInput.dataset.id = 'title-code-input'
    this.loadInput.rows = 3
    this.loadInput.placeholder = t('settings.codePlaceholder')
    this.loadInput.spellcheck = false
    this.loadInput.autocapitalize = 'off'
    this.loadInput.setAttribute('aria-label', t('settings.codeAria'))
    this.loadError = el('p', 'settings-error')
    this.loadError.setAttribute('role', 'alert')
    this.fileInput = el('input', '')
    this.fileInput.type = 'file'
    this.fileInput.accept = '.txt,text/plain'
    this.fileInput.hidden = true
    this.fileInput.addEventListener('change', () => void this.loadFile())
    const row = el('div', 'actions')
    row.append(
      createButton({ id: 'title-code-read', label: t('common.load'), variant: 'primary', onPress: () => this.readCode(this.loadInput.value) }),
      createButton({ id: 'title-code-file', label: t('common.loadFile'), ariaLabel: t('common.loadFileAria'), icon: 'doc', onPress: () => this.fileInput.click() }),
    )
    sec.append(this.loadInput, this.loadError, row, this.fileInput)
    // A phone that backed up to the cloud restores from Settings → Cloud backup.
    const cloudSec = el('div', 'settings-section')
    cloudSec.append(
      el('h3', '', t('settings.cloud')),
      el('p', 'settings-text', t('title.cloudText')),
      createButton({
        id: 'title-cloud',
        label: t('settings.cloudRestore'),
        onPress: () => {
          this.closeLoad()
          this.deps.openSettings()
        },
      }),
    )

    this.pick = el('div', 'settings-section title-pick')
    this.pick.hidden = true
    this.pickText = el('p', 'settings-text')
    this.pickSlots = el('div', 'title-pick-slots')
    this.replace = el('div', 'confirm')
    this.replace.hidden = true
    this.replaceText = el('p', '')
    const replaceActions = el('div', 'actions')
    replaceActions.append(
      createButton({ id: 'title-code-cancel', label: t('common.cancel'), onPress: () => this.cancelReplace() }),
      createButton({ id: 'title-code-replace', label: t('title.replace'), variant: 'danger', onPress: () => this.confirmReplace() }),
    )
    this.replace.append(this.replaceText, replaceActions)
    this.pick.append(el('h3', '', t('title.loadInto')), this.pickText, this.pickSlots, this.replace)
    sheet.append(head, sec, this.pick, cloudSec)
    loadRoot.append(sheet)
    this.loadRoot = loadRoot
    this.loadSheet = sheet
    root.append(loadRoot)
    this.root = root
  }

  get loadOpen(): boolean {
    return !this.loadRoot.hidden
  }

  get helpOpen(): boolean {
    return !this.helpRoot.hidden
  }

  closeHelp(): void {
    this.helpRoot.hidden = true
  }

  /** Today's line under Five at the counter. Called again when the tab comes back, since the day may have turned. */
  refreshDaily(): void {
    const key = todayKey()
    const n = dailyNumber(key)
    this.dailyBtn.disabled = n === 0
    if (n === 0) return setText(this.dailySub, t('daily.titleClock'))
    const log = loadDaily()
    const day = log.days[key]
    setText(
      this.dailySub,
      day
        ? t('daily.titleDone', { n, score: signedRub(day.score), streak: dailyStreak(log, key) })
        : t(log.run?.key === key ? 'daily.titleOpen' : 'daily.titleNew', { n }),
    )
  }

  /** The dot on Saves: hidden with no career; otherwise the Settings Saves card's count. */
  refreshSaves(): void {
    const any = this.slots.some((v) => v.career)
    const places = any ? this.deps.savePlaces() : 0
    this.savesDot.hidden = !any
    this.savesDot.classList.toggle('is-ok', places > 1)
    this.savesBtn.setAttribute('aria-label', !any ? t('title.saves') : places > 1 ? t('title.savesOk', { count: places }) : t('title.savesWarn'))
  }

  /** The phone's storage did not answer (`listSlots`): no slot may be filled or replaced. */
  private get unread(): boolean {
    return this.slots.some((v) => v.unread)
  }

  /** One line over the careers, until the title is drawn again. */
  say(text: string): void {
    this.reminder.hidden = false
    setText(this.reminder, text)
  }

  private openHelp(): void {
    this.helpRoot.hidden = false
    this.helpRoot.querySelector<HTMLButtonElement>('[data-id="title-help-close"]')?.focus()
  }

  /** Show the current slots. `now` is for the backup reminder. */
  render(slots: SlotView[], now = Date.now()): void {
    this.slots = slots
    this.busy.clear()
    const recent = mostRecentSlot(slots, true)
    const free = slots.find((v) => !v.career && !v.damaged)
    this.continueBtn.hidden = !recent && !free
    this.unsavedBtn.hidden = !this.unread
    setText(this.continueLabel, t(this.unread ? 'title.retry' : recent ? 'title.continue' : 'title.start'))
    if (this.unread) setText(this.continueSub, t('title.retrySub'))
    else if (recent?.career) setText(this.continueSub, t('title.continueSub', { slot: recent.slot, shop: shopLabel(recent.career), day: recent.career.day }))
    else if (free) setText(this.continueSub, t('title.startSub', { slot: free.slot }))

    this.refreshSaves()
    this.refreshDaily()

    const last = lastBackupAt()
    const due = backupReminderDue(slots.some((s) => s.career?.progress), last, now)
    this.reminder.hidden = !due
    if (due) {
      setText(this.reminder, last === null ? t('title.reminderNever') : t('title.reminderLast', { age: backupAgeText(last, now) }))
    }

    if (this.unread) this.say(t('title.unread'))

    this.list.replaceChildren(...slots.map((s) => this.safeCard(s, now)))
    if (this.loadOpen && this.pending) this.renderPick()
  }

  /**
   * A career whose card will not draw shows as a save that can't be read, with Delete, and the title still
   * opens (1.9.0.1: one bent save used to stop every launch at "The shop could not open").
   */
  private safeCard(view: SlotView, now: number): HTMLElement {
    try {
      return this.card(view, now)
    } catch (err) {
      console.warn(`Lombard: slot ${view.slot} would not draw`, err)
      return this.card({ slot: view.slot, career: null, damaged: true }, now)
    }
  }

  private card(view: SlotView, now: number): HTMLElement {
    const { slot, career } = view
    const li = el('li', 'slot-card')
    li.dataset.id = `slot-${slot}`
    const main = el('button', 'slot-main')
    main.type = 'button'
    const no = el('span', 'slot-no', t('common.slotN', { slot }))
    if (career?.end) {
      li.classList.add('is-ended')
      main.dataset.id = `slot-ending-${slot}`
      main.setAttribute('aria-label', t('title.endedAria', { slot, shop: shopLabel(career), title: career.end.title }))
      main.append(
        no,
        el('span', 'slot-shop', shopLabel(career)),
        el('span', 'slot-title', career.end.title),
        el('span', 'slot-when', t('title.ended', { count: career.end.daysRun, how: t(Object.hasOwn(END_LABEL, career.end.kind) ? END_LABEL[career.end.kind] : 'title.end.retired') })),
      )
      main.addEventListener('click', () => this.once(slot, () => this.deps.play(slot)))
    } else if (career) {
      main.dataset.id = `slot-play-${slot}`
      main.setAttribute('aria-label', t('title.playAria', { slot, shop: shopLabel(career), day: career.day }))
      main.append(
        no,
        el('span', 'slot-shop', shopLabel(career)),
        el('span', 'slot-stats', t('title.stats', { day: career.day, cash: rub(career.cash) })),
        el('span', 'slot-when', t('title.lastPlayed', { when: lastPlayedText(career.savedAt, now) })),
      )
      main.addEventListener('click', () => this.once(slot, () => this.deps.play(slot)))
    } else if (view.unread) {
      li.classList.add('is-damaged')
      main.disabled = true
      main.append(no, el('span', 'slot-shop', t('title.unreadSlot')))
    } else if (view.damaged) {
      li.classList.add('is-damaged')
      main.disabled = true
      main.append(no, el('span', 'slot-shop', t('title.unreadable')), el('span', 'slot-when', t('title.unreadableHint')))
    } else {
      li.classList.add('is-empty')
      main.dataset.id = `slot-new-${slot}`
      main.setAttribute('aria-label', t('title.emptyAria', { slot }))
      const plus = el('span', 'slot-plus')
      plus.innerHTML = icons.plus
      main.append(no, el('span', 'slot-shop', t('title.empty')), plus)
      main.addEventListener('click', () => this.once(slot, () => this.deps.newCareer(slot)))
    }
    li.append(main)
    const redraw = () => this.list.replaceChildren(...this.slots.map((s) => this.safeCard(s, now)))
    const ask = (what: 'delete' | 'new') => {
      this.confirm = { slot, what }
      redraw()
      this.list.querySelector<HTMLButtonElement>(`[data-id="slot-confirm-cancel-${slot}"]`)?.focus()
    }
    if (career || view.damaged) {
      const side = el('div', 'slot-side')
      if (career?.end) {
        side.append(
          createButton({ id: `slot-renew-${slot}`, label: t('title.newCareer'), variant: 'ghost', className: 'slot-delete slot-renew', ariaLabel: t('title.renewAria', { slot }), onPress: () => ask('new') }),
        )
      }
      side.append(
        createButton({ id: `slot-delete-${slot}`, label: t('common.delete'), variant: 'ghost', className: 'slot-delete', ariaLabel: t('title.deleteAria', { slot }), onPress: () => ask('delete') }),
      )
      li.append(side)
      if (this.confirm?.slot === slot) {
        const what = this.confirm.what
        const confirm = el('div', 'confirm slot-confirm')
        const text = !career
          ? t('title.deleteUnreadable')
          : what === 'new'
            ? t('title.renewConfirm', { slot, shop: shopLabel(career) })
            : career.end
              ? t('title.deleteEnded', { shop: shopLabel(career), title: career.end.title })
              : t('title.deleteCareer', { shop: shopLabel(career), day: career.day, cash: rub(career.cash) })
        confirm.append(el('p', '', text))
        const acts = el('div', 'actions')
        acts.append(
          createButton({
            id: `slot-confirm-cancel-${slot}`,
            label: t('common.cancel'),
            onPress: () => {
              this.confirm = null
              redraw()
            },
          }),
          createButton({
            id: what === 'new' ? `slot-renew-confirm-${slot}` : `slot-delete-confirm-${slot}`,
            label: t(what === 'new' ? 'title.newCareer' : 'common.delete'),
            variant: 'danger',
            onPress: () => {
              this.confirm = null
              this.once(slot, () => (what === 'new' ? this.deps.newCareer(slot) : this.deps.deleteSlot(slot)))
            },
          }),
        )
        confirm.append(acts)
        li.append(confirm)
      }
    }
    return li
  }

  /** One storage action per slot at a time (a double tap must not start two careers). */
  private once(slot: SlotNo, fn: () => void): void {
    if (this.busy.has(slot)) return
    this.busy.add(slot)
    fn()
  }

  // --- load save code ---------------------------------------------------------

  private openLoad(): void {
    this.loadInput.value = ''
    this.loadError.textContent = ''
    this.pending = null
    this.pendingSlot = null
    this.pick.hidden = true
    this.replace.hidden = true
    this.loadRoot.hidden = false
    this.loadSheet.scrollTop = 0
    this.loadInput.focus()
  }

  closeLoad(): void {
    this.loadRoot.hidden = true
    this.pending = null
    this.pendingSlot = null
  }

  private async loadFile(): Promise<void> {
    const file = this.fileInput.files?.[0]
    this.fileInput.value = ''
    if (!file) return
    try {
      this.readCode(await readBackupFile(file), t('settings.fileEmpty'))
    } catch (err) {
      this.pending = null
      this.pick.hidden = true
      this.loadError.textContent = (err as Error).message || t('settings.fileUnreadable')
    }
  }

  private readCode(input: string, emptyMessage = t('settings.pasteFirst')): void {
    const code = input.trim()
    this.loadError.textContent = ''
    this.pick.hidden = true
    this.pending = null
    if (!code) {
      this.loadError.textContent = emptyMessage
      return
    }
    try {
      this.pending = decodeSaveCode(code)
    } catch (err) {
      this.loadError.textContent = err instanceof SaveCodeError ? err.message : t('settings.codeBad')
      return
    }
    this.pendingSlot = null
    this.renderPick()
    this.pick.hidden = false
    this.pick.scrollIntoView({ block: 'nearest' })
  }

  private renderPick(): void {
    const s = this.pending
    if (!s) return
    setText(
      this.pickText,
      t('title.pick', { shop: s.meta.intro ? t('title.aNewShop') : s.shop.name, day: s.calendar.day, cash: rub(s.cash), count: s.inventory.length }),
    )
    this.pickSlots.replaceChildren(
      ...this.slots.map((v) => {
        const b = el('button', 'segment title-pick-slot')
        b.type = 'button'
        b.dataset.id = `title-code-slot-${v.slot}`
        b.classList.toggle('is-selected', this.pendingSlot === v.slot)
        b.append(
          el('span', 'title-pick-no', t('common.slotN', { slot: v.slot })),
          el('span', 'title-pick-what', v.career ? t('title.pickCareer', { shop: shopLabel(v.career), day: v.career.day }) : t(v.unread ? 'title.unreadSlot' : v.damaged ? 'title.pickUnreadable' : 'title.pickEmpty')),
        )
        b.disabled = v.unread === true
        b.addEventListener('click', () => this.choose(v))
        return b
      }),
    )
  }

  private choose(v: SlotView): void {
    if (!this.pending) return
    if (!v.career && !v.damaged) {
      this.finishLoad(v.slot)
      return
    }
    this.pendingSlot = v.slot
    this.renderPick()
    this.replaceText.textContent = v.career
      ? t('title.replaceCareer', { shop: shopLabel(v.career), day: v.career.day, cash: rub(v.career.cash), slot: v.slot })
      : t('title.replaceUnreadable', { slot: v.slot })
    this.replace.hidden = false
    this.replace.querySelector<HTMLButtonElement>('[data-id="title-code-cancel"]')?.focus()
  }

  private cancelReplace(): void {
    this.pendingSlot = null
    this.replace.hidden = true
    this.renderPick()
  }

  private confirmReplace(): void {
    if (this.pendingSlot) this.finishLoad(this.pendingSlot)
  }

  private finishLoad(slot: SlotNo): void {
    const s = this.pending
    if (!s) return
    this.closeLoad()
    this.deps.loadCode(s, slot)
  }
}

/** The studio's single-colour maple leaf (the same path as longlight.games), built as SVG nodes, never as markup. */
const LEAF_PATH = 'm11.46 24 0.27-5.14a0.57 0.57 0 0 0-0.66-0.58l-5.12 0.9 0.69-1.91a0.39 0.39 0 0 0-0.12-0.43l-5.6-4.54 1.26-0.59a0.39 0.39 0 0 0 0.2-0.47l-1.11-3.41 3.23 0.68a0.39 0.39 0 0 0 0.43-0.23l0.63-1.47 2.52 2.7a0.39 0.39 0 0 0 0.66-0.34l-1.21-6.27 1.95 1.13a0.39 0.39 0 0 0 0.54-0.16l1.98-3.88 1.98 3.88a0.39 0.39 0 0 0 0.54 0.16l1.95-1.13-1.21 6.27a0.39 0.39 0 0 0 0.66 0.34l2.52-2.7 0.63 1.47a0.39 0.39 0 0 0 0.43 0.23l3.23-0.68-1.11 3.41a0.39 0.39 0 0 0 0.2 0.47l1.26 0.59-5.6 4.54a0.39 0.39 0 0 0-0.12 0.43l0.69 1.91-5.12-0.9a0.57 0.57 0 0 0-0.66 0.58l0.27 5.14z'
function mapleLeaf(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', 'title-leaf')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', LEAF_PATH)
  svg.append(path)
  return svg
}
