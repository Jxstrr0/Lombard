import { startedState } from './helpers'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeAutosave, deleteCareer, deleteSlot, flushSaves, listCareers, listSlots, loadLatestCareer, loadSlot, onSavedElsewhere, onSaveResult, putInSlot, savedElsewhere, saveCareer, slotChanged } from '../src/persist/autosave'
import { reducer } from '../src/game/actions'
import { CURRENT_VERSION } from '../src/game/save/migrations'
import { type GameState } from '../src/game/state'

const career = (id: string, seed = 1, cash?: number): GameState => {
  const s = startedState(seed, id)
  return cash === undefined ? s : { ...s, cash }
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  // A fresh, empty database for every test.
  globalThis.indexedDB = new IDBFactory()
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(async () => {
  onSavedElsewhere(null)
  onSaveResult(null)
  await closeAutosave()
  vi.restoreAllMocks()
})

/** Write a raw record behind the module's back (to simulate old or corrupt data). */
async function putRaw(record: unknown): Promise<void> {
  const db = await openDB('lombard', 1, {
    upgrade(d) {
      d.createObjectStore('careers', { keyPath: 'careerId' }).createIndex('savedAt', 'savedAt')
    },
  })
  await db.put('careers', record)
  db.close()
}

describe('autosave round trip', () => {
  it('returns null when nothing was saved', async () => {
    expect(await loadLatestCareer()).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  })

  it('saves and loads a career', async () => {
    let s = startedState(42, 'c-one')
    s = reducer(s, { type: 'day/open' })
    await saveCareer(s)
    expect(await loadLatestCareer()).toEqual(s)
  })

  it('stores the record shape { careerId, savedAt, version, state }', async () => {
    await saveCareer(career('shape'))
    const db = await openDB('lombard')
    const rec = await db.get('careers', 'shape')
    db.close()
    expect(rec).toMatchObject({ careerId: 'shape', version: CURRENT_VERSION })
    expect(typeof rec.savedAt).toBe('number')
    expect(rec.state.meta.careerId).toBe('shape')
  })

  it('saving the same career again overwrites it', async () => {
    await saveCareer(career('same', 1, 100))
    await saveCareer(career('same', 1, 200))
    expect((await loadLatestCareer())?.cash).toBe(200)
    expect(await listCareers()).toHaveLength(1)
  })
})

describe('latest wins', () => {
  it('loads the most recently saved career, even for back-to-back saves', async () => {
    await saveCareer(career('a'))
    await saveCareer(career('b'))
    expect((await loadLatestCareer())?.meta.careerId).toBe('b')
    await saveCareer(career('a', 1, 999))
    const latest = await loadLatestCareer()
    expect(latest?.meta.careerId).toBe('a')
    expect(latest?.cash).toBe(999)
  })

  it('lists careers newest first', async () => {
    await saveCareer(career('a'))
    await saveCareer(career('b'))
    await saveCareer(career('c'))
    expect((await listCareers()).map((c) => c.careerId)).toEqual(['c', 'b', 'a'])
    const [first] = await listCareers()
    expect(first).toMatchObject({ day: 1, date: '2014-03-03', cash: career('c').cash })
  })
})

describe('delete', () => {
  it('removes a career and falls back to the previous one', async () => {
    await saveCareer(career('a'))
    await saveCareer(career('b'))
    await deleteCareer('b')
    expect((await loadLatestCareer())?.meta.careerId).toBe('a')
    await deleteCareer('a')
    expect(await loadLatestCareer()).toBeNull()
  })

  it('deleting a missing career is harmless', async () => {
    await expect(deleteCareer('nope')).resolves.toBeUndefined()
    expect(warn).not.toHaveBeenCalled()
  })

  it('a save queued for the career being deleted does not resurrect it', async () => {
    await saveCareer(career('x'))
    const pending = saveCareer(career('x', 1, 5)) // in flight
    const queuedSave = saveCareer(career('x', 1, 6)) // waiting
    await deleteCareer('x')
    await Promise.all([pending, queuedSave])
    expect(await loadLatestCareer()).toBeNull()
  })
})

describe('corrupt and old records', () => {
  it('skips a corrupt newest record with a warning and returns the older valid one', async () => {
    await saveCareer(career('good', 1, 123))
    await putRaw({ careerId: 'bad', savedAt: Date.now() + 100_000, version: 2, state: { hello: 'world' } })
    const loaded = await loadLatestCareer()
    expect(loaded?.meta.careerId).toBe('good')
    expect(loaded?.cash).toBe(123)
    expect(warn).toHaveBeenCalled()
  })

  it('skips records with a missing or non-object state', async () => {
    await saveCareer(career('good'))
    await putRaw({ careerId: 'no-state', savedAt: Date.now() + 200_000, version: 2 })
    await putRaw({ careerId: 'null-state', savedAt: Date.now() + 300_000, version: 2, state: null })
    await putRaw({ careerId: 'str-state', savedAt: Date.now() + 400_000, version: 2, state: 'oops' })
    expect((await loadLatestCareer())?.meta.careerId).toBe('good')
    expect(warn).toHaveBeenCalledTimes(3)
  })

  it('returns null (not a throw) when every record is corrupt, and leaves them in place', async () => {
    await putRaw({ careerId: 'bad', savedAt: Date.now() + 100_000, version: 2, state: [] })
    expect(await loadLatestCareer()).toBeNull()
    expect(warn).toHaveBeenCalled()
    const db = await openDB('lombard')
    expect(await db.count('careers')).toBe(1)
    db.close()
  })

  it('skips a record from a newer game version', async () => {
    const s = career('future')
    await putRaw({ careerId: 'future', savedAt: Date.now() + 100_000, version: 99, state: { ...s, meta: { ...s.meta, version: 99 } } })
    expect(await loadLatestCareer()).toBeNull()
    expect(warn).toHaveBeenCalled()
  })

  it('migrates an M0 (version 1) record on load', async () => {
    const v1 = {
      meta: { version: 1, seed: 5, careerId: 'm0', rng: 5 },
      calendar: { day: 3, weekday: 2, season: 'spring', date: '2014-03-05' },
      cash: 70_000,
      shop: { slots: [], upgrades: [], security: 0 },
      inventory: [],
      loans: [],
      customers: {},
      queue: [],
      current: null,
      inspect: null,
      haggle: null,
      crime: { heat: 0, pressure: 0, fenceTrust: 0, flags: [] },
      story: { arcs: {}, pendingEvents: [] },
      reputation: { general: 0, byGroup: { neighbourhood: 0, police: 0, mob: 0, specialists: 0 } },
      stats: { customersSeen: 4 },
      settings: { reduceMotion: false, textScale: 1 },
      narration: 'hi',
    }
    await putRaw({ careerId: 'm0', savedAt: Date.now() + 100_000, version: 1, state: v1 })
    const loaded = await loadLatestCareer()
    expect(loaded?.meta).toMatchObject({ careerId: 'm0', version: CURRENT_VERSION, nextId: 1 })
    expect(loaded?.stats.customersSeen).toBe(4)
    expect(loaded?.day.phase).toBe('closed')
  })

  it('listCareers also skips corrupt records', async () => {
    await saveCareer(career('good'))
    await putRaw({ careerId: 'bad', savedAt: Date.now() + 100_000, version: 2, state: {} })
    expect((await listCareers()).map((c) => c.careerId)).toEqual(['good'])
    expect((await listCareers()).map((c) => c.careerId)).not.toContain('bad')
  })
})

describe('career slots (M4)', () => {
  it('migrates the pre-M4 autosave (no slot) into slot 1 and writes the slot back', async () => {
    const base = career('legacy', 1, 54_321)
    const legacy = { ...base, shop: { ...base.shop, name: 'Kelbo Pawn' } }
    await putRaw({ careerId: 'legacy', savedAt: Date.now(), version: CURRENT_VERSION, state: legacy })
    const slots = await listSlots()
    expect(slots.map((s) => s.career?.careerId ?? null)).toEqual(['legacy', null, null])
    expect(slots[0]!.career).toMatchObject({ shopName: 'Kelbo Pawn', cash: 54_321, day: 1 })
    const db = await openDB('lombard')
    expect((await db.get('careers', 'legacy')).slot).toBe(1)
    db.close()
    expect(await loadSlot(1)).toEqual(legacy)
    // Idempotent: a second read changes nothing.
    expect((await listSlots()).map((s) => s.career?.careerId ?? null)).toEqual(['legacy', null, null])
  })

  it('migrates an M1-shaped (version 2) record without a slot too, running the state migrations', async () => {
    const v2 = {
      meta: { version: 2, seed: 5, careerId: 'm1', rng: 5, nextId: 3 },
      calendar: { day: 6, weekday: 2, season: 'spring', date: '2014-03-08' },
      cash: 91_000,
      shop: { slots: [], upgrades: [], security: 0 },
      inventory: [],
      paid: {},
      loans: [],
      customers: {},
      queue: [],
      current: null,
      inspect: null,
      haggle: null,
      day: { phase: 'closed', clock: 0, served: 0, total: 0, openingCash: 91_000, log: [] },
      history: [],
      crime: { heat: 0, pressure: 0, fenceTrust: 0, flags: [] },
      story: { arcs: {}, pendingEvents: [] },
      reputation: { general: 0, byGroup: { neighbourhood: 0, police: 0, mob: 0, specialists: 0 } },
      stats: { customersSeen: 4, itemsBought: 0, itemsSold: 0, totalSpent: 0, totalEarned: 0, bestDeal: 0, worstDeal: 0, fakesBought: 0 },
      settings: { reduceMotion: false, textScale: 1.15 },
      narration: 'hi',
    }
    await putRaw({ careerId: 'm1', savedAt: Date.now(), version: 2, state: v2 })
    const [first] = await listSlots()
    expect(first!.career).toMatchObject({ careerId: 'm1', day: 6, cash: 91_000 })
    expect((await loadSlot(1))?.meta.version).toBe(CURRENT_VERSION)
  })

  it('autosaves keep the record in its slot', async () => {
    await putInSlot(career('a'), 2)
    await saveCareer(career('a', 1, 777))
    const slots = await listSlots()
    expect(slots[1]!.career).toMatchObject({ careerId: 'a', cash: 777 })
    expect(slots[0]!.career).toBeNull()
  })

  it('putInSlot replaces the career in that slot and leaves the others', async () => {
    await putInSlot(career('one'), 1)
    await putInSlot(career('two'), 2)
    await putInSlot(career('new-two'), 2)
    expect((await listSlots()).map((s) => s.career?.careerId ?? null)).toEqual(['one', 'new-two', null])
    expect((await listCareers()).map((c) => c.careerId).sort()).toEqual(['new-two', 'one'])
  })

  it('the same save code loaded into a second slot gets its own careerId', async () => {
    await putInSlot(career('same'), 1)
    const stored = await putInSlot(career('same', 1, 5), 3)
    expect(stored?.meta.careerId).not.toBe('same')
    const slots = await listSlots()
    expect(slots[0]!.career?.careerId).toBe('same')
    expect(slots[2]!.career?.careerId).toBe(stored?.meta.careerId)
  })

  it('deleteSlot removes only that slot; a damaged record occupies its slot until deleted', async () => {
    await putInSlot(career('keep'), 1)
    await putRaw({ careerId: 'broken', savedAt: Date.now(), version: CURRENT_VERSION, slot: 2, state: { nope: true } })
    let slots = await listSlots()
    expect(slots[1]).toMatchObject({ career: null, damaged: true })
    await deleteSlot(2)
    slots = await listSlots()
    expect(slots[1]).toMatchObject({ career: null, damaged: false })
    expect(slots[0]!.career?.careerId).toBe('keep')
  })

  it('a pending autosave of a deleted slot does not bring it back', async () => {
    await putInSlot(career('gone'), 1)
    void saveCareer(career('gone', 1, 2), 1)
    await deleteSlot(1)
    await flushSaves()
    expect((await listSlots())[0]!.career).toBeNull()
  })
})

describe('two tabs (1.4.7.0)', () => {
  /** What another tab's autosave leaves behind: the same career, saved again with its own savedAt. */
  const otherTabSaves = (id: string, cash: number, savedAt: number, slot = 1) =>
    putRaw({ careerId: id, savedAt, version: CURRENT_VERSION, slot, state: career(id, 1, cash) })

  it("an autosave never lands on top of another tab's newer save, and main is told", async () => {
    await putInSlot(career('shop', 1, 100), 1)
    expect(await loadSlot(1)).not.toBeNull()
    const told: string[] = []
    onSavedElsewhere((id) => told.push(id))
    await otherTabSaves('shop', 900, Date.now() + 60_000)
    expect(await savedElsewhere('shop')).toBe(true)
    await saveCareer(career('shop', 1, 150), 1)
    expect((await listSlots())[0]!.career).toMatchObject({ careerId: 'shop', cash: 900 })
    expect(told).toEqual(['shop'])
    // Still refused on the next try: this tab's copy stays old until it loads the newer save.
    await saveCareer(career('shop', 1, 160), 1)
    expect((await listSlots())[0]!.career?.cash).toBe(900)
    expect(warn).not.toHaveBeenCalled()
  })

  it('loading the newer save lets this tab save again', async () => {
    await putInSlot(career('shop', 1, 100), 1)
    await otherTabSaves('shop', 900, Date.now() + 60_000)
    await saveCareer(career('shop', 1, 150), 1)
    expect((await loadSlot(1))?.cash).toBe(900)
    expect(await savedElsewhere('shop')).toBe(false)
    await saveCareer(career('shop', 1, 950), 1)
    expect((await listSlots())[0]!.career?.cash).toBe(950)
  })

  it("is caught even when the other tab's clock is behind", async () => {
    await putInSlot(career('shop', 1, 100), 1)
    await otherTabSaves('shop', 900, 1000) // a savedAt from 1970
    expect(await savedElsewhere('shop')).toBe(true)
    await saveCareer(career('shop', 1, 150), 1)
    expect((await listSlots())[0]!.career?.cash).toBe(900)
  })

  it("this tab's own saves, and the slot list's rewrite, never trip it", async () => {
    const told: string[] = []
    onSavedElsewhere((id) => told.push(id))
    await putInSlot(career('shop', 1, 100), 2)
    await saveCareer(career('shop', 1, 110))
    await listSlots()
    await saveCareer(career('shop', 1, 120))
    expect(await savedElsewhere('shop')).toBe(false)
    expect((await listSlots())[1]!.career?.cash).toBe(120)
    expect(told).toEqual([])
  })

  it('a career this tab never read saves as before', async () => {
    await otherTabSaves('shop', 900, Date.now() - 60_000)
    expect(await savedElsewhere('shop')).toBe(false)
    await saveCareer(career('shop', 1, 150), 1)
    expect((await listSlots())[0]!.career?.cash).toBe(150)
  })

  it('a record that is gone (deleted elsewhere, or cleared by the browser) can still be saved', async () => {
    await putInSlot(career('shop', 1, 100), 1)
    const db = await openDB('lombard', 1)
    await db.delete('careers', 'shop')
    db.close()
    expect(await savedElsewhere('shop')).toBe(false)
    await saveCareer(career('shop', 1, 150), 1)
    expect((await listSlots())[0]!.career?.cash).toBe(150)
  })

  it("a deliberate replace (new career, loaded save code) still goes over another tab's save", async () => {
    await putInSlot(career('shop', 1, 100), 1)
    await otherTabSaves('shop', 900, Date.now() + 60_000)
    await putInSlot(career('shop', 1, 5), 1)
    expect((await listSlots())[0]!.career?.cash).toBe(5)
    await saveCareer(career('shop', 1, 6), 1)
    expect((await listSlots())[0]!.career?.cash).toBe(6)
  })

  it('a failing hook never breaks saving', async () => {
    await putInSlot(career('shop', 1, 100), 1)
    onSavedElsewhere(() => {
      throw new Error('boom')
    })
    await otherTabSaves('shop', 900, Date.now() + 60_000)
    await expect(saveCareer(career('shop', 1, 150), 1)).resolves.toBeUndefined()
    expect((await listSlots())[0]!.career?.cash).toBe(900)
  })
})

describe('write coalescing', () => {
  it('rapid saves collapse to at most two writes and the last state wins', async () => {
    await saveCareer(career('warm')) // open the database first so the count below is only the burst
    const put = vi.spyOn(IDBObjectStore.prototype, 'put')
    const promises = Array.from({ length: 25 }, (_, i) => saveCareer(career('burst', 1, 1000 + i)))
    await Promise.all(promises)
    expect(put.mock.calls.length).toBeLessThanOrEqual(2)
    expect(put.mock.calls.length).toBeGreaterThanOrEqual(1)
    expect((await loadLatestCareer())?.cash).toBe(1024)
  })

  it('a save issued while another is in flight still lands', async () => {
    const first = saveCareer(career('seq', 1, 1))
    await Promise.resolve()
    const second = saveCareer(career('seq', 1, 2))
    await Promise.all([first, second])
    expect((await loadLatestCareer())?.cash).toBe(2)
    // and the writer is free again afterwards
    await saveCareer(career('seq', 1, 3))
    expect((await loadLatestCareer())?.cash).toBe(3)
  })
})

describe('storage failures never throw', () => {
  it('survives indexedDB being unavailable (private mode)', async () => {
    globalThis.indexedDB = {
      open() {
        throw new DOMException('denied', 'SecurityError')
      },
    } as unknown as IDBFactory
    await expect(saveCareer(career('p'))).resolves.toBeUndefined()
    await expect(loadLatestCareer()).resolves.toBeNull()
    await expect(listCareers()).resolves.toEqual([])
    await expect(deleteCareer('p')).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalled()
  })

  it('survives indexedDB being undefined entirely', async () => {
    // @ts-expect-error simulate a browser with no IndexedDB
    globalThis.indexedDB = undefined
    await expect(saveCareer(career('p'))).resolves.toBeUndefined()
    await expect(loadLatestCareer()).resolves.toBeNull()
  })

  it('survives a quota error on write, then recovers', async () => {
    await saveCareer(career('q', 1, 1))
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    await expect(saveCareer(career('q', 1, 2))).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalled()
    expect((await loadLatestCareer())?.cash).toBe(1)
    put.mockRestore()
    await saveCareer(career('q', 1, 3))
    expect((await loadLatestCareer())?.cash).toBe(3)
  })

  it('says when a write failed, and when one lands again (1.15.1.0)', async () => {
    const heard: boolean[] = []
    onSaveResult((ok) => heard.push(ok))
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    await saveCareer(career('q'))
    expect(await putInSlot(career('q2'), 1)).toBeNull()
    put.mockRestore()
    await saveCareer(career('q'))
    await putInSlot(career('q2'), 1)
    expect(heard).toEqual([false, false, true, true])
  })

  it('every slot reads as unread, never empty, without IndexedDB (1.15.1.0)', async () => {
    // @ts-expect-error simulate a browser with no IndexedDB
    globalThis.indexedDB = undefined
    expect((await listSlots()).every((s) => !s.career && !s.damaged && s.unread)).toBe(true)
    await expect(loadSlot(1)).resolves.toBeNull()
    await expect(putInSlot(career('x'), 1)).resolves.toBeNull()
    await expect(deleteSlot(1)).resolves.toBeUndefined()
  })

  it('one failed read of the slots is tried again and shows the careers (1.15.1.0)', async () => {
    await putInSlot(career('kept'), 1)
    const all = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementationOnce(() => {
      throw new DOMException('Connection to Indexed Database server lost', 'UnknownError')
    })
    const slots = await listSlots()
    all.mockRestore()
    expect(slots[0]!.career?.careerId).toBe('kept')
    expect(slots.some((s) => s.unread)).toBe(false)
  })

  it('retries opening the database after a failed open', async () => {
    const real = globalThis.indexedDB
    globalThis.indexedDB = {
      open() {
        throw new Error('blocked')
      },
    } as unknown as IDBFactory
    await saveCareer(career('r'))
    globalThis.indexedDB = real
    await saveCareer(career('r', 1, 7))
    expect((await loadLatestCareer())?.cash).toBe(7)
  })
})

describe('a slot is only written over when the title showed what is in it (1.15.1.0)', () => {
  it('an empty card is old once another tab has filled the slot', async () => {
    const [one, two] = await listSlots()
    expect(await slotChanged(one!)).toBe(false)
    await putInSlot(career('other-tab'), 1)
    expect(await slotChanged(one!)).toBe(true)
    expect(await slotChanged(two!)).toBe(false)
    expect(await slotChanged((await listSlots())[0]!)).toBe(false)
  })

  it('a career played on in another tab counts too, and a damaged save shown as damaged does not', async () => {
    await putInSlot(career('a', 1, 100), 1)
    const [one] = await listSlots()
    await saveCareer(career('a', 1, 200), 1)
    expect(await slotChanged(one!)).toBe(true)
    await putRaw({ careerId: 'bent', savedAt: 5, version: CURRENT_VERSION, state: null, slot: 2 })
    expect(await slotChanged((await listSlots())[1]!)).toBe(false)
  })

  it('a slot that was not read, or cannot be read now, is never fair game', async () => {
    await putInSlot(career('a'), 1)
    const [one] = await listSlots()
    const real = globalThis.indexedDB
    await closeAutosave()
    // @ts-expect-error simulate storage that stopped answering
    globalThis.indexedDB = undefined
    const [unread] = await listSlots()
    expect(await slotChanged(one!)).toBe(true)
    globalThis.indexedDB = real
    expect(await slotChanged(unread!)).toBe(true)
  })
})
