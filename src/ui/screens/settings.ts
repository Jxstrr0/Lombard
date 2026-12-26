/**
 * Shared Longlight layout (1.8.0.0, Kelbo 8 Dec 2026: the same layout in every
 * game, each keeping its own look): the sheet opens on Main menu and a Saves
 * card (On this phone, Backup code, Cloud backup, each with its state, and a
 * "Safe in N places" or "Only on this phone" badge). A row opens the Saves
 * view (the three save sections below) with a ‹ Settings button back. Under the
 * card, folds Sound, Display and Help and about, one open at a time; a closed
 * fold says what is set.
 *
 * Settings sheet (Longlight palette): the saves (On this phone, Backup code
 * with copy, file and load, Cloud backup), main menu, sound and ambience level, graphics quality, reduce motion, text
 * size. Loading a code (pasted or from a file) asks for confirmation inline (no
 * browser dialogs).
 *
 * From the title screen (M4) it opens in 'title' mode: only the device
 * settings (sound, graphics, comfort) and Cloud backup, whose Restore from
 * cloud is how a new phone gets its careers back; the backup code and main
 * menu need a career.
 * New careers start from a slot on the title screen.
 */
import type { SoundSettings } from '../../audio/settings'
import { AMBIENCE_LEVELS } from '../../data/audio'
import type { PlainKey } from '../../data/strings'
import { t } from '../../data/strings'
import type { Action } from '../../game/actions'
import { decodeSaveCode, encodeSaveCode, SaveCodeError } from '../../game/save/code'
import { readSlots } from '../../game/save/cloudCopy'
import { readAllSlots } from '../../persist/autosave'
import { showCloudCode, type Cloud } from '../../persist/cloud'
import type { GameState } from '../../game/state'
import { canOpenPassport, openCareerPassport } from '../../persist/passport'
import { PRIVACY_URL, playCountsOn, playCountsShown, setPlayCounts } from '../../persist/analytics'
import { backupAgeText, keepStorage, lastBackupAt, markBackedUp, readBackupFile, saveBackupFile, storageProtected } from '../../persist/safety'
import { createButton, el, setText } from '../components/button'
import { count, rub } from '../format'
import { supportLink, supporterLine } from './title'

export interface SettingsDeps {
  getState(): GameState
  dispatch(a: Action): void
  /** Swap in a loaded career, replacing the one in this slot (main also autosaves it). */
  replaceState(state: GameState): void
  /** Save, then back to the title screen and the career slots. */
  mainMenu(): void
  /** "Slot 2" for a career in a slot, null for an unsaved review career (?seed). */
  slotLabel(): string | null
  /** True while the career in play is not being kept on this phone. */
  notSaved(): boolean
  /** Persist and apply the reduce-motion override. */
  setReduceMotion(on: boolean): void
  /** Persist and apply the text size (a device setting). */
  setTextScale(scale: number): void
  /** Device sound settings (localStorage, not the career). */
  getSound(): SoundSettings
  setSound(patch: Partial<SoundSettings>): void
  /** Device graphics quality (render/perf.ts). */
  getGraphics(): GraphicsInfo
  setGraphics(choice: GraphicsChoice): void
  /** The first-deal guide comes back with the next seller (ui/guide.ts). */
  showTips?(): void
  /** Cloud backup of the three slots (persist/cloud.ts). */
  cloud: Cloud
  /** Replace every slot with a checked cloud copy (null empties a slot), then show the title screen. */
  restoreCloud(states: (GameState | null)[], text: string, savedAt: number, copy: string): Promise<void>
}

export type GraphicsChoice = 'auto' | 'low' | 'mid' | 'high'

export interface GraphicsInfo {
  choice: GraphicsChoice
  /** The tier in use (Auto's current pick). */
  tier: Exclude<GraphicsChoice, 'auto'>
  /** Whether this page's WebGL context has MSAA (fixed until reload). */
  antialias: boolean
  /** Whether the tier in use wants MSAA. */
  wantsAntialias: boolean
}

export const GRAPHICS_CHOICES: readonly { value: GraphicsChoice; label: PlainKey }[] = [
  { value: 'auto', label: 'graphics.auto' },
  { value: 'low', label: 'graphics.low' },
  { value: 'mid', label: 'graphics.mid' },
  { value: 'high', label: 'graphics.high' },
]

export const TEXT_SCALES = [
  { value: 0.9, label: 'text.small' },
  { value: 1, label: 'text.normal' },
  { value: 1.15, label: 'text.large' },
  { value: 1.3, label: 'text.larger' },
] as const satisfies readonly { value: number; label: PlainKey }[]

/**
 * How many places the careers are kept: this phone, a backup code in the last 30 days (only
 * counted with a career to back up) and a working cloud copy. The Saves card's badge and the
 * dot on the title's Saves button both read this, so they always agree.
 */
export function savePlaces(cloud: Cloud, hasCareer: boolean): number {
  const c = cloud.state
  const last = lastBackupAt()
  const recent = last !== null && Date.now() - last < 30 * 24 * 3600 * 1000
  const cloudKept = c.on && !cloud.error && !!c.code && !!c.last
  return 1 + (recent && hasCareer ? 1 : 0) + (cloudKept ? 1 : 0)
}

export class SettingsSheet {
  readonly root: HTMLElement
  private sheet: HTMLElement
  private copyStatus: HTMLElement
  private manual: HTMLTextAreaElement
  private storageLine: HTMLElement
  private backupLine: HTMLElement
  private fileInput: HTMLInputElement
  private loadInput: HTMLTextAreaElement
  private loadError: HTMLElement
  private loadConfirm: HTMLElement
  private loadConfirmText: HTMLElement
  private pending: GameState | null = null
  private careerSections: HTMLElement[]
  private menuSec: HTMLElement
  private menuText: HTMLElement
  private loadText: HTMLElement
  private motion: HTMLButtonElement
  private sound: HTMLButtonElement
  private playCounts: HTMLButtonElement
  private ambience: HTMLButtonElement[] = []
  private graphics: HTMLButtonElement[] = []
  private graphicsNote: HTMLElement
  private sizes: HTMLButtonElement[] = []
  private onClose: (() => void) | null = null
  private mode: 'game' | 'title' | 'daily' = 'game'
  private phoneText: HTMLElement
  private cloudStatus: HTMLElement
  private cloudInfo: HTMLElement
  private cloudSwitch: HTMLButtonElement[] = []
  private cloudCodeRow: HTMLElement
  private cloudCode: HTMLInputElement
  private cloudNow: HTMLButtonElement
  /** Another phone's copy is up there: get it, or keep this phone's. */
  private cloudTwo: HTMLElement
  private cloudNote: HTMLElement
  private cloudFind: HTMLInputElement
  private cloudError: HTMLElement
  private cloudConfirm: HTMLElement
  private cloudConfirmText: HTMLElement
  private cloudPending: { states: (GameState | null)[]; text: string; savedAt: number; copy: string } | null = null
  private mainView!: HTMLElement
  private savesView!: HTMLElement
  private backBtn!: HTMLButtonElement
  private headTitle!: HTMLElement
  private badge!: HTMLElement
  private rowState: Record<'phone' | 'code' | 'cloud', HTMLElement> = {} as Record<'phone' | 'code' | 'cloud', HTMLElement>
  private foldSum: Record<'sound' | 'display' | 'help', HTMLElement> = {} as Record<'sound' | 'display' | 'help', HTMLElement>
  private sections: { phone: HTMLElement; code: HTMLElement; cloud: HTMLElement } | null = null

  constructor(private readonly deps: SettingsDeps) {
    const root = el('div', 'overlay settings-overlay')
    root.hidden = true
    root.addEventListener('click', (e) => {
      if (e.target === root) this.close()
    })
    const sheet = el('section', 'sheet menu settings')
    sheet.dataset.id = 'settings'
    sheet.setAttribute('role', 'dialog')
    sheet.setAttribute('aria-modal', 'true')
    sheet.setAttribute('aria-label', t('common.settings'))

    const head = el('div', 'sheet-head')
    head.append(
      el('h2', '', t('common.settings')),
      createButton({ id: 'settings-close', label: '', icon: 'close', variant: 'ghost', ariaLabel: t('settings.closeAria'), onPress: () => this.close() }),
    )

    // --- saves: on this phone
    const phoneSec = this.section(t('settings.phone'), '')
    this.phoneText = el('p', 'settings-text')

    // --- saves: backup code (copy, file, load)
    const copySec = this.section(t('settings.saveCode'), t('settings.saveCodeText'))
    const copyBtn = createButton({ id: 'copy-code', label: t('settings.copy'), icon: 'copy', variant: 'primary', onPress: () => void this.copy() })
    const fileBtn = createButton({ id: 'save-file', label: t('settings.saveFile'), icon: 'doc', onPress: () => void this.saveFile() })
    this.copyStatus = el('p', 'settings-status')
    this.copyStatus.setAttribute('role', 'status')
    this.manual = el('textarea', 'code-box')
    this.manual.dataset.id = 'code-manual'
    this.manual.readOnly = true
    this.manual.rows = 3
    this.manual.hidden = true
    this.manual.setAttribute('aria-label', t('settings.yourCode'))
    this.manual.addEventListener('focus', () => this.manual.select())
    // Copied by hand from the fallback box: that counts as a backup too.
    this.manual.addEventListener('copy', () => this.backedUp())
    this.backupLine = el('p', 'settings-text settings-small')
    this.backupLine.dataset.id = 'last-backup'
    this.storageLine = el('p', 'settings-text settings-small')
    this.storageLine.dataset.id = 'storage-status'
    this.storageLine.hidden = true
    const copyActions = el('div', 'actions')
    copyActions.append(copyBtn, fileBtn)
    copySec.append(copyActions, this.copyStatus, this.manual)
    phoneSec.append(this.phoneText, this.backupLine, this.storageLine)

    // --- load a code (same section as the copy)
    const loadSec = copySec
    loadSec.append(el('h4', 'settings-sub', t('settings.loadHead')))
    this.loadText = el('p', 'settings-text')
    loadSec.append(this.loadText)
    this.loadInput = el('textarea', 'code-box')
    this.loadInput.dataset.id = 'code-input'
    this.loadInput.rows = 3
    this.loadInput.placeholder = t('settings.codePlaceholder')
    this.loadInput.setAttribute('aria-label', t('settings.codeAria'))
    this.loadInput.spellcheck = false
    this.loadInput.autocapitalize = 'off'
    this.loadError = el('p', 'settings-error')
    this.loadError.setAttribute('role', 'alert')
    const loadBtn = createButton({ id: 'load-code', label: t('common.load'), onPress: () => this.tryLoad(this.loadInput.value) })
    this.fileInput = el('input', '')
    this.fileInput.type = 'file'
    this.fileInput.accept = '.txt,text/plain'
    this.fileInput.hidden = true
    this.fileInput.dataset.id = 'backup-file-input'
    this.fileInput.addEventListener('change', () => void this.loadFile())
    const loadFileBtn = createButton({ id: 'load-file', label: t('common.loadFile'), ariaLabel: t('common.loadFileAria'), icon: 'doc', onPress: () => this.fileInput.click() })
    const loadRow = el('div', 'actions')
    loadRow.append(loadBtn, loadFileBtn)
    this.loadConfirm = el('div', 'confirm')
    this.loadConfirm.hidden = true
    this.loadConfirmText = el('p', '')
    const loadActions = el('div', 'actions')
    loadActions.append(
      createButton({ id: 'load-cancel', label: t('common.cancel'), onPress: () => this.cancelLoad() }),
      createButton({ id: 'load-confirm', label: t('settings.replace'), variant: 'danger', onPress: () => this.confirmLoad() }),
    )
    this.loadConfirm.append(this.loadConfirmText, loadActions)
    loadSec.append(this.loadInput, this.loadError, loadRow, this.fileInput, this.loadConfirm)

    // --- main menu (M4)
    const menuSec = this.section(t('common.mainMenu'), '')
    this.menuText = el('p', 'settings-text')
    const menuBtn = createButton({
      id: 'main-menu',
      label: t('common.mainMenu'),
      icon: 'back',
      onPress: () => {
        this.close()
        this.deps.mainMenu()
      },
    })
    menuSec.append(this.menuText, menuBtn)
    this.menuSec = menuSec

    // --- the Longlight Passport (a studio piece: persist/passport.ts)
    const passSec = this.section(t('settings.passport'), t('settings.passportText'))
    const passNote = el('p', 'settings-text')
    passNote.hidden = true
    const passBtn = createButton({
      id: 'passport',
      label: t('settings.passportBtn'),
      // Straight from the tap: a browser only opens a new tab from one.
      onPress: () => {
        const sent = openCareerPassport(this.deps.getState())
        passNote.hidden = sent
        if (!sent) setText(passNote, t('settings.passportEmpty'))
      },
    })
    passBtn.style.borderColor = '#D97757'
    passSec.append(passBtn, passNote)
    passSec.hidden = !canOpenPassport()
    this.careerSections = [phoneSec, copySec, ...(canOpenPassport() ? [passSec] : [])]

    // --- saves: cloud backup (also on the title screen: a new phone restores from here)
    const cloudSec = el('div', 'settings-section')
    cloudSec.dataset.id = 'cloud'
    const cloudHead = el('div', 'settings-head-row')
    this.cloudStatus = el('span', 'settings-badge')
    this.cloudStatus.dataset.id = 'cloud-status'
    cloudHead.append(el('h3', '', t('settings.cloud')), this.cloudStatus)
    this.cloudInfo = el('p', 'settings-text')
    this.cloudInfo.dataset.id = 'cloud-info'
    const cloudRow = el('div', 'segmented')
    cloudRow.setAttribute('role', 'radiogroup')
    cloudRow.setAttribute('aria-label', t('settings.cloud'))
    for (const on of [true, false]) {
      const b = el('button', 'segment', t(on ? 'settings.cloudOn' : 'settings.cloudOff'))
      b.type = 'button'
      b.dataset.id = on ? 'cloud-on' : 'cloud-off'
      b.setAttribute('role', 'radio')
      b.addEventListener('click', () => this.deps.cloud.setOn(on))
      this.cloudSwitch.push(b)
      cloudRow.append(b)
    }
    this.cloudCodeRow = el('div', 'cloud-code-row')
    this.cloudCode = el('input', 'code-box code-line')
    this.cloudCode.readOnly = true
    this.cloudCode.dataset.id = 'cloud-code'
    this.cloudCode.setAttribute('aria-label', t('settings.cloudCodeLabel'))
    this.cloudCode.addEventListener('focus', () => this.cloudCode.select())
    this.cloudCodeRow.append(
      this.cloudCode,
      createButton({ id: 'cloud-copy', label: t('settings.cloudCopy'), icon: 'copy', onPress: () => void this.copyCloudCode() }),
    )
    this.cloudTwo = el('div', 'actions')
    this.cloudTwo.append(
      createButton({
        id: 'cloud-get',
        label: t('settings.cloudGet'),
        onPress: () => {
          this.cloudFind.value = showCloudCode(this.deps.cloud.state.code ?? '')
          void this.findCloud()
        },
      }),
      createButton({ id: 'cloud-keep', label: t('settings.cloudKeep'), onPress: () => this.deps.cloud.keepMine() }),
    )
    this.cloudNow = createButton({ id: 'cloud-now', label: t('settings.cloudNow'), onPress: () => this.deps.cloud.now() })
    this.cloudNote = el('p', 'settings-status')
    this.cloudNote.setAttribute('role', 'status')
    this.cloudFind = el('input', 'code-box code-line')
    this.cloudFind.dataset.id = 'cloud-find'
    this.cloudFind.placeholder = 'K7QF-2MXP-9WCD-HT4R'
    this.cloudFind.autocapitalize = 'characters'
    this.cloudFind.spellcheck = false
    this.cloudFind.setAttribute('aria-label', t('settings.cloudFind'))
    this.cloudError = el('p', 'settings-error')
    this.cloudError.setAttribute('role', 'alert')
    const findBtn = createButton({ id: 'cloud-restore', label: t('settings.cloudRestore'), onPress: () => void this.findCloud() })
    this.cloudConfirm = el('div', 'confirm')
    this.cloudConfirm.hidden = true
    this.cloudConfirmText = el('p', '')
    const cloudActions = el('div', 'actions')
    cloudActions.append(
      createButton({ id: 'cloud-cancel', label: t('common.cancel'), onPress: () => this.cancelCloud() }),
      createButton({ id: 'cloud-confirm', label: t('settings.replace'), variant: 'danger', onPress: () => void this.confirmCloud() }),
    )
    this.cloudConfirm.append(this.cloudConfirmText, cloudActions)
    cloudSec.append(
      cloudHead,
      this.cloudInfo,
      cloudRow,
      this.cloudCodeRow,
      this.cloudNow,
      this.cloudTwo,
      this.cloudNote,
      el('h4', 'settings-sub', t('settings.cloudRestore')),
      el('label', 'settings-label', t('settings.cloudFind')),
      this.cloudFind,
      this.cloudError,
      findBtn,
      this.cloudConfirm,
    )
    this.cloudFind.id = 'cloud-find-input'
    cloudSec.querySelector('label')!.htmlFor = 'cloud-find-input'

    // --- sound
    const soundSec = this.section(t('settings.sound'), '')
    this.sound = el('button', 'switch')
    this.sound.type = 'button'
    this.sound.dataset.id = 'sound'
    this.sound.setAttribute('role', 'switch')
    this.sound.innerHTML = '<span class="switch-label"></span><span class="switch-track"><span class="switch-thumb"></span></span><span class="switch-state"></span>'
    setText(this.sound.querySelector<HTMLElement>('.switch-label')!, t('settings.sound'))
    this.sound.addEventListener('click', () => {
      this.deps.setSound({ enabled: !this.deps.getSound().enabled })
      this.render(this.deps.getState())
    })
    const ambLabel = el('div', 'settings-label', t('settings.ambience'))
    const ambRow = el('div', 'segmented')
    ambRow.setAttribute('role', 'radiogroup')
    ambRow.setAttribute('aria-label', t('settings.ambience'))
    for (const l of AMBIENCE_LEVELS) {
      const b = el('button', 'segment', l.label)
      b.type = 'button'
      b.dataset.id = `ambience-${Math.round(l.value * 100)}`
      b.setAttribute('role', 'radio')
      b.addEventListener('click', () => {
        this.deps.setSound({ ambience: l.value })
        this.render(this.deps.getState())
      })
      this.ambience.push(b)
      ambRow.append(b)
    }
    soundSec.append(this.sound, ambLabel, ambRow)

    // --- graphics
    const gfxSec = this.section(t('settings.graphics'), t('settings.graphicsText'))
    const gfxRow = el('div', 'segmented')
    gfxRow.setAttribute('role', 'radiogroup')
    gfxRow.setAttribute('aria-label', t('settings.graphicsAria'))
    for (const g of GRAPHICS_CHOICES) {
      const b = el('button', 'segment', t(g.label))
      b.type = 'button'
      b.dataset.id = `graphics-${g.value}`
      b.setAttribute('role', 'radio')
      b.addEventListener('click', () => {
        this.deps.setGraphics(g.value)
        this.render(this.deps.getState())
      })
      this.graphics.push(b)
      gfxRow.append(b)
    }
    this.graphicsNote = el('p', 'settings-status')
    gfxSec.append(gfxRow, this.graphicsNote)

    // --- comfort
    const comfort = this.section(t('settings.comfort'), '')
    this.motion = el('button', 'switch')
    this.motion.type = 'button'
    this.motion.dataset.id = 'reduce-motion'
    this.motion.setAttribute('role', 'switch')
    this.motion.innerHTML = '<span class="switch-label"></span><span class="switch-track"><span class="switch-thumb"></span></span><span class="switch-state"></span>'
    setText(this.motion.querySelector<HTMLElement>('.switch-label')!, t('settings.motion'))
    this.motion.addEventListener('click', () => {
      const on = !this.deps.getState().settings.reduceMotion
      this.deps.setReduceMotion(on)
    })
    const sizeLabel = el('div', 'settings-label', t('settings.textSize'))
    const sizeRow = el('div', 'segmented')
    sizeRow.setAttribute('role', 'radiogroup')
    sizeRow.setAttribute('aria-label', t('settings.textSize'))
    for (const s of TEXT_SCALES) {
      const b = el('button', 'segment', t(s.label))
      b.type = 'button'
      b.dataset.id = `text-${Math.round(s.value * 100)}`
      b.setAttribute('role', 'radio')
      b.style.fontSize = `${s.value}rem`
      b.addEventListener('click', () => this.deps.setTextScale(s.value))
      this.sizes.push(b)
      sizeRow.append(b)
    }
    comfort.append(this.motion, sizeLabel, sizeRow)

    // --- play counts (persist/analytics.ts): anonymous, On by default, hidden on itch.io
    const countsSec = this.section(t('settings.playCounts'), '')
    countsSec.dataset.id = 'play-counts'
    countsSec.hidden = !playCountsShown()
    this.playCounts = el('button', 'switch')
    this.playCounts.type = 'button'
    this.playCounts.dataset.id = 'play-counts-switch'
    this.playCounts.setAttribute('role', 'switch')
    this.playCounts.innerHTML = '<span class="switch-label"></span><span class="switch-track"><span class="switch-thumb"></span></span><span class="switch-state"></span>'
    setText(this.playCounts.querySelector<HTMLElement>('.switch-label')!, t('settings.playCounts'))
    this.playCounts.addEventListener('click', () => {
      setPlayCounts(!playCountsOn())
      this.render(this.deps.getState())
    })
    const countsText = el('p', 'settings-text settings-small', `${t('settings.playCountsText')} `)
    const privacy = el('a', '', t('settings.privacy'))
    privacy.href = PRIVACY_URL
    privacy.target = '_blank'
    privacy.rel = 'noopener'
    countsText.append(privacy)
    countsSec.append(this.playCounts, countsText)

    const foot = el('p', 'settings-foot', t('settings.foot', { version: __GAME_VERSION__, sha: __BUILD_SHA__, date: __BUILD_DATE__ }))

    // --- the shared layout: a ‹ Settings button for the Saves view, the Saves card, the folds
    this.headTitle = head.querySelector('h2')!
    this.backBtn = createButton({ id: 'settings-back', label: t('settings.backTo'), icon: 'back', variant: 'ghost', onPress: () => this.showSaves(false) })
    this.backBtn.hidden = true
    head.prepend(this.backBtn)
    this.sections = { phone: phoneSec, code: copySec, cloud: cloudSec }
    const card = el('div', 'msaves')
    card.dataset.id = 'saves-card'
    const cardHead = el('div', 'mhd')
    this.badge = el('span', 'mbadge')
    this.badge.dataset.id = 'saves-badge'
    cardHead.append(el('h3', '', t('settings.savesHead')), this.badge)
    card.append(cardHead)
    const rows: HTMLElement[] = []
    for (const [part, name] of [['phone', t('settings.phone')], ['code', t('settings.saveCode')], ['cloud', t('settings.cloud')]] as const) {
      const row = el('button', 'mrow')
      row.type = 'button'
      row.dataset.id = `saves-${part}`
      const text = el('span', '')
      this.rowState[part] = el('small', '')
      text.append(el('strong', '', name), this.rowState[part])
      row.append(text)
      row.addEventListener('click', () => this.showSaves(true, part))
      card.append(row)
      rows.push(row)
    }
    // The phone and code rows need a career (hidden on the title screen, like their sections).
    this.careerSections.push(rows[0]!, rows[1]!)
    const fold = (id: 'sound' | 'display' | 'help', name: string, ...body: HTMLElement[]) => {
      const d = el('details', 'mfold')
      d.dataset.fold = id
      const sum = el('summary', '')
      sum.dataset.id = `fold-${id}`
      this.foldSum[id] = el('span', 'msum')
      sum.append(el('strong', '', name), this.foldSum[id])
      d.append(sum, ...body)
      return d
    }
    const tipsBtn = createButton({
      id: 'show-tips',
      label: t('settings.showTips'),
      variant: 'ghost',
      onPress: () => {
        deps.showTips?.()
        tipsBtn.textContent = t('settings.tipsOn')
      },
    })
    this.mainView = el('div', 'mview')
    this.mainView.append(
      menuSec,
      card,
      fold('sound', t('settings.sound'), soundSec),
      fold('display', t('settings.display'), gfxSec, comfort),
      fold('help', t('settings.helpAbout'), tipsBtn, passSec, countsSec, foot),
      supportLink('settings-support'),
      supporterLine('settings-supporter'),
    )
    this.savesView = el('div', 'sview')
    this.savesView.hidden = true
    this.savesView.append(phoneSec, copySec, cloudSec)
    // One fold open at a time ("toggle" doesn't bubble, so listen on the way down).
    sheet.addEventListener(
      'toggle',
      (e) => {
        const d = e.target as HTMLElement
        if (!(d instanceof HTMLDetailsElement) || !d.open || !d.classList.contains('mfold')) return
        for (const x of sheet.querySelectorAll<HTMLDetailsElement>('details.mfold[open]')) if (x !== d) x.open = false
      },
      true,
    )
    sheet.append(head, this.mainView, this.savesView)
    root.append(sheet)
    this.root = root
    this.sheet = sheet
  }

  get isOpen(): boolean {
    return !this.root.hidden
  }

  open(onClose?: () => void, mode: 'game' | 'title' | 'daily' = 'game'): void {
    this.onClose = onClose ?? null
    for (const sec of this.careerSections) sec.hidden = mode !== 'game'
    // The daily has no career to back up, but it does have a way out.
    this.menuSec.hidden = mode === 'title'
    const slot = this.deps.slotLabel()
    setText(
      this.loadText,
      slot ? t('settings.loadTextSlot', { slot }) : t(this.deps.notSaved() ? 'settings.loadTextLost' : 'settings.loadTextTest'),
    )
    this.cloudNote.textContent = ''
    this.cloudError.textContent = ''
    this.cancelCloud()
    this.deps.cloud.onChange = () => this.renderCloud()
    this.renderCloud()
    this.mode = mode
    this.renderKept()
    this.copyStatus.textContent = ''
    this.manual.hidden = true
    this.loadError.textContent = ''
    this.cancelLoad()
    this.render(this.deps.getState())
    this.refreshSafety()
    this.showSaves(false)
    this.root.hidden = false
    this.sheet.scrollTop = 0
    this.sheet.querySelector<HTMLButtonElement>('[data-id="settings-close"]')?.focus()
  }

  close(): void {
    if (this.root.hidden) return
    this.root.hidden = true
    this.deps.cloud.onChange = null
    this.onClose?.()
  }

  render(state: GameState): void {
    const rm = state.settings.reduceMotion
    this.motion.setAttribute('aria-checked', String(rm))
    this.motion.classList.toggle('is-on', rm)
    setText(this.motion.querySelector<HTMLElement>('.switch-state')!, t(rm ? 'common.on' : 'common.off'))
    const snd = this.deps.getSound()
    this.sound.setAttribute('aria-checked', String(snd.enabled))
    this.sound.classList.toggle('is-on', snd.enabled)
    setText(this.sound.querySelector<HTMLElement>('.switch-state')!, t(snd.enabled ? 'common.on' : 'common.off'))
    for (const [i, b] of this.ambience.entries()) {
      const on = AMBIENCE_LEVELS[i]!.value === snd.ambience
      b.classList.toggle('is-selected', on)
      b.setAttribute('aria-checked', String(on))
      b.disabled = !snd.enabled
    }
    const counts = playCountsOn()
    this.playCounts.setAttribute('aria-checked', String(counts))
    this.playCounts.classList.toggle('is-on', counts)
    setText(this.playCounts.querySelector<HTMLElement>('.switch-state')!, t(counts ? 'common.on' : 'common.off'))
    const gfx = this.deps.getGraphics()
    for (const [i, b] of this.graphics.entries()) {
      const on = GRAPHICS_CHOICES[i]!.value === gfx.choice
      b.classList.toggle('is-selected', on)
      b.setAttribute('aria-checked', String(on))
    }
    const label = (tier: GraphicsChoice) => {
      const key = GRAPHICS_CHOICES.find((g) => g.value === tier)?.label
      return key ? t(key) : tier
    }
    const notes: string[] = []
    if (gfx.choice === 'auto') notes.push(t('settings.using', { tier: label(gfx.tier) }))
    if (gfx.wantsAntialias !== gfx.antialias) notes.push(t(gfx.wantsAntialias ? 'settings.aaOn' : 'settings.aaOff'))
    setText(this.graphicsNote, notes.join(' '))

    const scale = state.settings.textScale
    for (const [i, b] of this.sizes.entries()) {
      const on = Math.abs(TEXT_SCALES[i]!.value - scale) < 0.01
      b.classList.toggle('is-selected', on)
      b.setAttribute('aria-checked', String(on))
    }

    // The folds' one-line summaries.
    const amb = AMBIENCE_LEVELS.find((l) => l.value === snd.ambience)
    setText(this.foldSum.sound, snd.enabled ? `${t('common.on')} · ${amb ? amb.label : ''}` : t('common.off'))
    const size = TEXT_SCALES.find((x) => Math.abs(x.value - scale) < 0.01)
    setText(this.foldSum.display, `${label(gfx.choice)} · ${size ? t(size.label) : ''}${rm ? ` · ${t('settings.motionShort')}` : ''}`)
    setText(this.foldSum.help, t('settings.helpSum'))
  }

  /** The Saves view (true, opened at a part) or the main Settings view (false). */
  private showSaves(on: boolean, part?: 'phone' | 'code' | 'cloud'): void {
    this.mainView.hidden = on
    this.savesView.hidden = !on
    this.backBtn.hidden = !on
    setText(this.headTitle, on ? t('settings.savesHead') : t('common.settings'))
    const at = on && part ? this.sections?.[part] : null
    this.sheet.scrollTop = at ? Math.max(0, at.offsetTop - 8) : 0
    if (!on) this.renderSaves()
  }

  /** Where the career is kept, or that it isn't, in every line that says so. */
  renderKept(): void {
    const slot = this.deps.slotLabel()
    const lost = this.deps.notSaved()
    setText(this.phoneText, lost ? t('settings.phoneLost') : slot ? t('settings.phoneSlot', { slot }) : t('settings.phoneTest'))
    setText(
      this.menuText,
      this.mode === 'daily' ? t('daily.menuText') : lost ? t('settings.menuTextLost') : slot ? t('settings.menuTextSlot', { slot }) : t('settings.menuTextTest'),
    )
    this.renderSaves()
  }

  /** The Saves card's rows and badge: how many places the careers are kept. */
  private renderSaves(): void {
    const cloud = this.deps.cloud
    const c = cloud.state
    const slot = this.deps.slotLabel()
    const last = lastBackupAt()
    const cloudOk = c.on && !cloud.error
    const places = savePlaces(cloud, !!slot)
    const lost = this.deps.notSaved()
    setText(this.badge, lost ? t('settings.notKept') : places > 1 ? t('settings.safeIn', { count: places }) : t('settings.onlyPhone'))
    this.badge.classList.toggle('is-ok', places > 1 && !lost)
    this.rowState.phone.classList.toggle('is-warn', lost)
    setText(this.rowState.phone, lost ? t('settings.phoneRowLost') : slot ? t('settings.phoneRow', { slot }) : t('settings.phoneTest'))
    setText(this.rowState.code, t('settings.codeRow', { age: backupAgeText(last, Date.now()) }))
    this.rowState.code.classList.toggle('is-warn', last === null)
    setText(this.rowState.cloud, c.on ? cloud.status() : t('settings.cloudRowOff'))
    this.rowState.cloud.classList.toggle('is-warn', !cloudOk)
  }

  private renderCloud(): void {
    const cloud = this.deps.cloud
    const c = cloud.state
    this.renderSaves()
    setText(this.cloudStatus, cloud.status())
    setText(this.cloudInfo, cloud.info())
    for (const [i, b] of this.cloudSwitch.entries()) {
      const on = (i === 0) === c.on
      b.classList.toggle('is-selected', on)
      b.setAttribute('aria-checked', String(on))
    }
    this.cloudCodeRow.hidden = !c.code
    this.cloudCode.value = c.code ? showCloudCode(c.code) : ''
    this.cloudNow.hidden = !c.on || cloud.error === 'newer'
    this.cloudTwo.hidden = !c.on || cloud.error !== 'newer'
  }

  private async copyCloudCode(): Promise<void> {
    const code = this.deps.cloud.state.code
    if (!code) return
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(showCloudCode(code))
      this.cloudNote.textContent = t('settings.cloudCopied')
    } catch {
      this.cloudCode.focus()
      this.cloudCode.select()
    }
  }

  /** Fetch the copy, check every slot in it (readSlots), then ask before replacing anything. */
  private async findCloud(): Promise<void> {
    this.cancelCloud()
    this.cloudError.textContent = ''
    this.cloudNote.textContent = t('settings.cloudLooking')
    const text = this.cloudFind.value
    const found = await this.deps.cloud.find(text)
    this.cloudNote.textContent = ''
    if (!found.ok) {
      this.cloudError.textContent = found.reason
      return
    }
    let states: (GameState | null)[]
    try {
      states = readSlots(found.backup)
    } catch (err) {
      this.cloudError.textContent = err instanceof SaveCodeError ? err.message : t('cloud.unreadable')
      return
    }
    this.cloudPending = { states, text, savedAt: found.savedAt, copy: found.backup }
    // Saves that can't be read count too: ask before anything is replaced.
    const all = await readAllSlots()
    if (all?.every((s) => s === null)) return this.confirmCloud()
    setText(this.cloudConfirmText, t('settings.cloudHolds', { count: states.filter((s) => s !== null).length }))
    this.cloudConfirm.hidden = false
  }

  private cancelCloud(): void {
    this.cloudPending = null
    this.cloudConfirm.hidden = true
  }

  private async confirmCloud(): Promise<void> {
    const p = this.cloudPending
    if (!p) return
    this.cancelCloud()
    this.cloudFind.value = ''
    await this.deps.restoreCloud(p.states, p.text, p.savedAt, p.copy)
    this.close()
  }

  private section(title: string, text: string): HTMLElement {
    const s = el('div', 'settings-section')
    s.append(el('h3', '', title))
    if (text) s.append(el('p', 'settings-text', text))
    return s
  }

  private async copy(): Promise<void> {
    let code: string
    try {
      code = encodeSaveCode(this.deps.getState())
    } catch (err) {
      this.copyStatus.textContent = t('settings.codeFailed', { error: (err as Error).message })
      return
    }
    this.manual.value = code
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(code)
      this.copyStatus.textContent = t('settings.copied', { n: count(code.length) })
      this.manual.hidden = true
      this.backedUp()
    } catch {
      // Older mobile browsers: show the code selected for a manual copy.
      this.copyStatus.textContent = t('settings.copyBlocked')
      this.manual.hidden = false
      this.manual.focus()
      this.manual.select()
    }
  }

  /** Show when the last backup was made and whether the browser promised to keep the storage. */
  private refreshSafety(): void {
    setText(this.backupLine, t('settings.lastBackup', { age: backupAgeText(lastBackupAt(), Date.now()) }))
    void storageProtected().then((kept) => {
      this.storageLine.hidden = kept === null
      setText(
        this.storageLine,
        t(kept ? 'settings.storageKept' : 'settings.storageRisk'),
      )
    })
  }

  /** A backup was made: remember when, and ask the browser to keep the storage. */
  private backedUp(): void {
    markBackedUp()
    void keepStorage().finally(() => this.refreshSafety())
  }

  private async saveFile(): Promise<void> {
    let code: string
    try {
      code = encodeSaveCode(this.deps.getState())
    } catch (err) {
      this.copyStatus.textContent = t('settings.codeFailed', { error: (err as Error).message })
      return
    }
    this.manual.hidden = true
    const result = await saveBackupFile(code)
    if (result === 'cancelled') {
      this.copyStatus.textContent = ''
      return
    }
    if (result === 'failed') {
      this.copyStatus.textContent = t('settings.fileFailed')
      return
    }
    this.copyStatus.textContent = t(result === 'shared' ? 'settings.fileShared' : 'settings.fileSaved')
    this.backedUp()
  }

  private async loadFile(): Promise<void> {
    const file = this.fileInput.files?.[0]
    // Clear the picker so choosing the same file again still fires "change".
    this.fileInput.value = ''
    if (!file) return
    let text: string
    try {
      text = await readBackupFile(file)
    } catch (err) {
      this.loadConfirm.hidden = true
      this.pending = null
      this.loadError.textContent = (err as Error).message || t('settings.fileUnreadable')
      return
    }
    this.tryLoad(text, t('settings.fileEmpty'))
  }

  private tryLoad(input: string, emptyMessage = t('settings.pasteFirst')): void {
    const code = input.trim()
    this.loadError.textContent = ''
    this.loadConfirm.hidden = true
    if (!code) {
      this.loadError.textContent = emptyMessage
      return
    }
    try {
      this.pending = decodeSaveCode(code)
    } catch (err) {
      this.pending = null
      this.loadError.textContent =
        err instanceof SaveCodeError ? err.message : t('settings.codeBad')
      return
    }
    const s = this.pending
    const cur = this.deps.getState()
    this.loadConfirmText.textContent = t('settings.codeHolds', {
      day: s.calendar.day,
      cash: rub(s.cash),
      count: s.inventory.length,
      curDay: cur.calendar.day,
      curCash: rub(cur.cash),
    })
    this.loadConfirm.hidden = false
  }

  private cancelLoad(): void {
    this.pending = null
    this.loadConfirm.hidden = true
  }

  private confirmLoad(): void {
    if (!this.pending) return
    const s = this.pending
    this.pending = null
    this.loadConfirm.hidden = true
    this.loadInput.value = ''
    this.deps.replaceState(s)
    void keepStorage()
    this.close()
  }
}
