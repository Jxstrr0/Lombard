import { startedState } from './helpers'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeSaveCode, SaveCodeError } from '../src/game/save/code'
import { joinSlots, readSlots } from '../src/game/save/cloudCopy'
import { openDB } from 'idb'
import { closeAutosave, onSavedElsewhere, putInSlot, readAllSlots, saveCareer, flushSaves } from '../src/persist/autosave'
import { cleanCloudCode, Cloud, UnreadSave, fingerprint, newCloudCode, readCloudState, showCloudCode } from '../src/persist/cloud'

describe('cloud copy of the three slots', () => {
  const a = startedState(3, 'a')
  const b = startedState(4, 'b')

  it('round trips every slot, empty ones included', () => {
    const text = joinSlots([a, null, b])!
    expect(text.split('$')).toHaveLength(3)
    expect(text.split('$')[1]).toBe('LMB1.0')
    const back = readSlots(text)
    expect(back[0]?.meta.careerId).toBe('a')
    expect(back[1]).toBeNull()
    expect(back[2]?.meta.careerId).toBe('b')
  })

  it('has nothing to send when every slot is empty', () => {
    expect(joinSlots([null, null, null])).toBeNull()
  })

  it('refuses a copy of the wrong shape, all-empty, or with a damaged part', () => {
    const one = encodeSaveCode(a)
    expect(() => readSlots(one)).toThrow(SaveCodeError)
    expect(() => readSlots('LMB1.0$LMB1.0$LMB1.0')).toThrow(SaveCodeError)
    expect(() => readSlots(`${one}$${one}$${one}$${one}`)).toThrow(SaveCodeError)
    const broken = one.slice(0, -3) + 'zzz'
    expect(() => readSlots(`${one}$LMB1.0$${broken}`)).toThrow(SaveCodeError)
  })
})

describe('reading the slots for the cloud', () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(async () => {
    onSavedElsewhere(null)
    await closeAutosave()
    vi.restoreAllMocks()
  })

  it('reads each slot, and later saves still go through', async () => {
    await putInSlot(startedState(1, 'one'), 1)
    await putInSlot(startedState(2, 'two'), 3)
    const states = await readAllSlots()
    expect(states!.map((s) => s?.meta.careerId ?? null)).toEqual(['one', null, 'two'])
    // Reading for the cloud must not trip the two-tab guard on this tab's own next save.
    const told = vi.fn()
    onSavedElsewhere(told)
    void saveCareer({ ...startedState(2, 'two'), cash: 1234 })
    await flushSaves()
    expect(told).not.toHaveBeenCalled()
    expect((await readAllSlots())![2]?.cash).toBe(1234)
  })
})

describe('a good copy in the cloud is never replaced by a worse one (1.15.1.0)', () => {
  type Copy = { savedAt: number; code: string }
  let up: Map<string, Copy>
  let asked: string[]
  let answer: 'ok' | 'lost'
  const phone = (key: string, text: () => string | null) => new Cloud({ url: 'https://cloud.test/', key, backup: async () => text(), wait: 1e6 })
  const push = async (c: Cloud) => {
    c.soon()
    await c.send(false)
  }

  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    up = new Map()
    asked = []
    answer = 'ok'
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) })
    vi.stubGlobal('fetch', async (url: string, o: { method?: string; body?: string } = {}) => {
      const code = url.split('/').pop()!
      asked.push(o.method ?? 'GET')
      if (o.method === 'PUT') {
        up.set(code, JSON.parse(o.body!) as Copy)
        if (answer === 'lost') throw new TypeError('connection lost')
        return new Response('{}')
      }
      return up.has(code) ? new Response(JSON.stringify(up.get(code))) : new Response('{}', { status: 404 })
    })
  })
  afterEach(async () => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    await closeAutosave()
  })

  it('an old phone opened again does not send its old careers over the new phone\'s', async () => {
    let oldText = 'old-1'
    let newText = 'old-1'
    const oldPhone = phone('a', () => oldText)
    oldPhone.state.on = true
    await push(oldPhone)
    const code = oldPhone.state.code!
    const newPhone = phone('b', () => newText)
    newPhone.adopt(code, 1, up.get(code)!.code)
    newText = 'new-55-days-later'
    await push(newPhone)
    expect(up.get(code)!.code).toBe('new-55-days-later')

    vi.advanceTimersByTime(5 * 60_000)
    oldText = 'old-2'
    await push(oldPhone)
    expect(up.get(code)!.code).toBe('new-55-days-later')
    expect(oldPhone.error).toBe('newer')
    oldPhone.now() // still paused
    await vi.advanceTimersByTimeAsync(100)
    expect(up.get(code)!.code).toBe('new-55-days-later')

    // The player keeps this phone's: it goes up, and the other phone is asked in turn.
    oldPhone.keepMine()
    await vi.advanceTimersByTimeAsync(100)
    expect(up.get(code)!.code).toBe('old-2')
    expect(oldPhone.error).toBe('')
    vi.advanceTimersByTime(5 * 60_000)
    newText = 'new-again'
    await push(newPhone)
    expect(newPhone.error).toBe('newer')
  })

  it('a copy whose answer was lost is still this phone\'s own', async () => {
    let text = 'one'
    const p = phone('a', () => text)
    p.state.on = true
    await push(p)
    answer = 'lost'
    text = 'two'
    vi.advanceTimersByTime(5 * 60_000)
    await push(p)
    expect(p.error).toBe('failed')
    answer = 'ok'
    // The page was closed and opened in between: what was on its way is remembered.
    text = 'three'
    const again = phone('a', () => text)
    await push(again)
    expect(again.error).toBe('')
    expect(up.get(p.state.code!)!.code).toBe('three')
    expect(again.state.tryFp).toBeUndefined()
  })

  it('a second tab on the same phone is not another phone', async () => {
    let text = 'one'
    const a = phone('a', () => text)
    a.state.on = true
    await push(a)
    const code = a.state.code!
    const b = phone('a', () => text)
    expect(b.state.code).toBe(code)

    // Each tab sends in turn, long after the other last looked.
    for (const [tab, next] of [[b, 'two'], [a, 'three'], [b, 'four']] as const) {
      vi.advanceTimersByTime(5 * 60_000)
      text = next
      await push(tab)
      expect(tab.error).toBe('')
      expect(up.get(code)!.code).toBe(next)
    }

    // Sent by the other tab while this one was asking the cloud.
    const ask = globalThis.fetch
    vi.advanceTimersByTime(5 * 60_000)
    text = 'five'
    vi.stubGlobal('fetch', async (url: string, o?: RequestInit) => {
      vi.stubGlobal('fetch', ask)
      await push(b)
      text = 'six'
      return ask(url, o)
    })
    b.state.last = 0
    await push(a)
    expect(a.error).toBe('')

    // A real second phone still pauses both tabs, and picking in one lets the other go on.
    const other = phone('b', () => 'theirs')
    other.adopt(code, 1, up.get(code)!.code)
    await push(other)
    vi.advanceTimersByTime(5 * 60_000)
    text = 'seven'
    await push(a)
    await push(b)
    expect([a.error, b.error, up.get(code)!.code]).toEqual(['newer', 'newer', 'theirs'])
    b.keepMine()
    await vi.advanceTimersByTimeAsync(100)
    expect(up.get(code)!.code).toBe('seven')
    text = 'eight'
    await push(a)
    expect(a.error).toBe('')
    expect(up.get(code)!.code).toBe('eight')
  })

  it('an older tab follows a code restored in another, and looks before it sends there', async () => {
    let text = 'one'
    const a = phone('a', () => text)
    a.state.on = true
    await push(a)
    const first = a.state.code!
    const second = newCloudCode()
    up.set(second, { savedAt: 1, code: 'restored' })
    const b = phone('a', () => text)
    b.adopt(second, 1, 'restored')
    up.set(second, { savedAt: 2, code: 'played on elsewhere' })
    text = 'two' // within the minute: a's look was at the first copy, so it doesn't count
    await push(a)
    expect(a.state.code).toBe(second)
    expect(a.error).toBe('newer')
    expect(up.get(first)!.code).toBe('one')
    expect(up.get(second)!.code).toBe('played on elsewhere')
  })

  it('with storage full, a tab goes by what it remembers', async () => {
    let text = 'one'
    const p = phone('a', () => text)
    p.state.on = true
    await push(p)
    vi.stubGlobal('localStorage', { ...localStorage, setItem: () => { throw new Error('full') } })
    for (const next of ['two', 'three']) {
      vi.advanceTimersByTime(5 * 60_000)
      text = next
      await push(p)
      expect(p.error).toBe('')
    }
    expect(up.get(p.state.code!)!.code).toBe('three')
  })

  it('looks at most once a minute while playing', async () => {
    let n = 0
    const p = phone('a', () => `copy-${n++}`)
    p.state.on = true
    for (let i = 0; i < 8; i++) {
      await push(p)
      vi.advanceTimersByTime(15_000)
    }
    expect(asked.filter((m) => m === 'PUT')).toHaveLength(8)
    expect(asked.filter((m) => m === 'GET').length).toBeLessThanOrEqual(3)
  })

  it('a save that can\'t be read holds the backup, and a slot is never sent as empty because of it', async () => {
    vi.useRealTimers()
    await putInSlot(startedState(1, 'good'), 2)
    await putInSlot(startedState(2, 'bent'), 1)
    expect((await readAllSlots())!.map((s) => s?.meta.careerId ?? null)).toEqual(['bent', 'good', null])
    const db = await openDB('lombard', 1)
    const rec = (await db.get('careers', 'bent')) as { state: { cash: unknown } }
    await db.put('careers', { ...rec, state: { ...rec.state, cash: null } })
    db.close()
    expect(await readAllSlots()).toBeNull()
    let broken = true
    const p = new Cloud({
      url: 'https://cloud.test/',
      key: 'a',
      backup: async () => {
        if (broken) throw new UnreadSave()
        return 'all three'
      },
      wait: 1e6,
    })
    p.state.on = true
    await push(p)
    expect(asked).toEqual([])
    expect(p.error).toBe('unread')
    broken = false
    await push(p)
    expect(p.error).toBe('')
    expect(up.get(p.state.code!)!.code).toBe('all three')
  })
})

describe('cloud code', () => {
  it('makes 16 readable characters and cleans what people type', () => {
    const c = newCloudCode()
    expect(c).toMatch(/^[2-9A-HJKMNP-Z]{16}$/)
    expect(cleanCloudCode(showCloudCode(c).toLowerCase())).toBe(c)
    expect(cleanCloudCode('K7QF-2MXP-9WCD-HT4')).toBeNull()
    expect(cleanCloudCode('O0I1-2MXP-9WCD-HT4R')).toBeNull()
    // only text can be a code: an object with a broken toString used to throw and stop the launch (1.9.0.1)
    for (const odd of [{ toString: 'x' }, { toString: 1 }, [], 5, null, undefined, true]) expect(cleanCloudCode(odd)).toBeNull()
    expect(readCloudState('{"on":true,"code":{"toString":"x"}}')).toEqual({ code: null, on: true, last: 0, fp: '' })
  })

  it('reads odd stored settings as off with no code', () => {
    expect(readCloudState('{"on":"yes","code":"<b>","last":-5}')).toEqual({ code: null, on: false, last: 0, fp: '' })
    expect(readCloudState('not json')).toEqual({ code: null, on: false, last: 0, fp: '' })
    expect(fingerprint('a')).not.toBe(fingerprint('b'))
  })
})
