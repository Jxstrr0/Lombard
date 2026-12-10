import { startedState } from './helpers'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeSaveCode, SaveCodeError } from '../src/game/save/code'
import { joinSlots, readSlots } from '../src/game/save/cloudCopy'
import { closeAutosave, onSavedElsewhere, putInSlot, readAllSlots, saveCareer, flushSaves } from '../src/persist/autosave'
import { cleanCloudCode, fingerprint, newCloudCode, readCloudState, showCloudCode } from '../src/persist/cloud'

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
    expect(states.map((s) => s?.meta.careerId ?? null)).toEqual(['one', null, 'two'])
    // Reading for the cloud must not trip the two-tab guard on this tab's own next save.
    const told = vi.fn()
    onSavedElsewhere(told)
    void saveCareer({ ...startedState(2, 'two'), cash: 1234 })
    await flushSaves()
    expect(told).not.toHaveBeenCalled()
    expect((await readAllSlots())[2]?.cash).toBe(1234)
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
