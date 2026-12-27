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

describe('two phones never replace each other\'s copy unseen (1.15.3.0)', () => {
  // The service's own rules, small. To run these on the real Worker, give its folder (Kelbo.Website, Node 22):
  // SAVES_WORKER=/path/to/Kelbo.Website/.github/worker npx vitest run tests/cloud.test.ts
  type Service = (req: Request) => Promise<Response>
  const real = process.env.SAVES_WORKER
  const small = (): Service => {
    const rows = new Map<string, { receivedAt: number; code: string }>()
    return async (req) => {
      const row = rows.get(req.url)
      if (req.method === 'GET') return row ? Response.json({ savedAt: 1, ...row }) : Response.json({ error: 'none' }, { status: 404 })
      const { code, over } = (await req.json()) as { code: string; over?: number }
      if (row?.code === code) return Response.json({ ok: true, receivedAt: row.receivedAt, unchanged: true })
      if (over !== undefined && over !== (row?.receivedAt ?? 0)) return Response.json({ error: 'moved', receivedAt: row?.receivedAt ?? 0 }, { status: 409 })
      rows.set(req.url, { receivedAt: Date.now(), code })
      return Response.json({ ok: true, receivedAt: Date.now() })
    }
  }
  const worker = async (): Promise<Service> => {
    const [{ default: w }, { DatabaseSync }, { readFileSync }] = await Promise.all([
      import(/* @vite-ignore */ `${real}/saves.js`), import(/* @vite-ignore */ 'node:' + 'sqlite'), import(/* @vite-ignore */ 'node:' + 'fs'),
    ])
    const db = new DatabaseSync(':memory:')
    db.exec(readFileSync(`${real}/saves-schema.sql`, 'utf8'))
    w.limits.reset()
    const prepare = (sql: string, args: unknown[] = []) => ({
      bind: (...a: unknown[]) => prepare(sql, a),
      first: async () => db.prepare(sql).get(...args) ?? null,
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes), size_after: 1 } }),
    })
    const DB = { prepare, batch: async (list: { run: () => Promise<unknown> }[]) => { const out = []; for (const s of list) out.push(await s.run()); return out } }
    return (req) => w.fetch(req, { DB }, { waitUntil: () => {} })
  }

  const URL_ = 'https://saves.longlight.games/v1/lombard/'
  let service: Service
  let asked: string[]
  let working: number
  /** What the line does with a request: goes through, never leaves, or arrives with its answer lost. */
  let line: 'ok' | 'down' | 'lost'
  /** Run once, between the next look and the send that follows it. */
  let between: (() => Promise<void>) | null
  let strip: boolean

  const phone = (key: string, text: () => string) => new Cloud({ url: URL_, key, backup: async () => `LMB1.${text()}`, wait: 1e6 })
  const push = async (c: Cloud, leaving = false) => {
    c.soon()
    await c.send(leaving)
  }
  const settle = async () => {
    for (let quiet = 0; quiet < 10; quiet = working ? 0 : quiet + 1) await new Promise((r) => setImmediate(r))
  }
  const online = async (c: Cloud) => ((await (await service(new Request(URL_ + c.state.code))).json()) as { code: string }).code.slice(5)
  const later = () => vi.advanceTimersByTime(5 * 60_000 + 1)
  /** Two phones on one code, both up to date and both sure of the copy up there. */
  const two = async (a: () => string, b: () => string): Promise<[Cloud, Cloud]> => {
    const first = phone('a', a)
    first.state.on = true
    await push(first)
    const found = await first.find(first.state.code!)
    if (!found.ok) throw new Error(found.reason)
    const second = phone('b', b)
    second.adopt(first.state.code!, found.savedAt, found.backup)
    return [first, second]
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    service = real ? await worker() : small()
    asked = []
    working = 0
    line = 'ok'
    between = null
    strip = false
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) })
    vi.stubGlobal('fetch', async (url: string, o: { method?: string; body?: string } = {}) => {
      const how = line
      const method = o.method ?? 'GET'
      asked.push(method)
      working++
      try {
        if (how === 'down') throw new TypeError('no line')
        vi.advanceTimersByTime(7) // two copies never arrive in the same thousandth
        const r = await service(new Request(url, { method, body: o.body, headers: { Origin: 'https://lombard.longlight.games' } }))
        if (how === 'lost') throw new TypeError('connection lost')
        if (method === 'GET' && between) {
          const run = between
          between = null
          await run()
        }
        if (!strip) return r
        const old = (await r.json()) as Record<string, unknown>
        delete old.receivedAt
        return Response.json(old, { status: r.status })
      } finally {
        working--
      }
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('two phones in the same second: the second is refused, looks again and pauses', async () => {
    let mine = 'one'
    let theirs = 'one'
    const [a, b] = await two(() => mine, () => theirs)
    later()
    mine = 'mine'
    theirs = 'theirs'
    asked = []
    between = () => push(b)
    await push(a)
    expect(await online(a)).toBe('theirs')
    expect([a.error, b.error]).toEqual(['newer', ''])
    expect(asked).toEqual(['GET', 'GET', 'PUT', 'PUT', 'GET']) // a looks, b looks and sends, a is refused and looks once more

    // The same within the minute a look is trusted for.
    a.keepMine()
    await settle()
    expect(await online(a)).toBe('mine')
    mine = 'mine-2'
    theirs = 'theirs-2'
    await push(b)
    expect(b.error).toBe('newer')
    b.keepMine()
    await settle()
    expect(await online(a)).toBe('theirs-2')
    await push(a)
    expect(a.error).toBe('newer')
    expect(await online(a)).toBe('theirs-2')
  })

  it('"keep this one" replaces only the copy the player was asked about', async () => {
    let theirs = 'theirs'
    const [a, b] = await two(() => 'mine', () => theirs)
    a.state.fp = 'something older'
    await push(b)
    later()
    a.now()
    await settle()
    expect(a.error).toBe('newer')
    theirs = 'theirs-2'
    between = () => push(b) // arrives just after the look "keep" makes
    a.keepMine()
    await settle()
    expect(a.error).toBe('newer')
    expect(await online(a)).toBe('theirs-2')
    a.keepMine()
    await settle()
    expect(a.error).toBe('')
    expect(await online(a)).toBe('mine')
  })

  it('answers that got lost never look like another phone, however many', async () => {
    let text = 'one'
    const a = phone('a', () => text)
    a.state.on = true
    await push(a)
    line = 'lost'
    text = 'two' // stored, but a doesn't hear it
    await push(a)
    text = 'three' // refused: it means to replace "one"
    await push(a)
    line = 'ok'
    text = 'four'
    const again = phone('a', () => text) // closed and opened
    await push(again)
    expect(again.error).toBe('')
    expect(await online(again)).toBe('four')
    text = 'five'
    line = 'lost'
    await push(again)
    line = 'ok'
    text = 'six' // the same visit, within the minute: refused, looked at, sent
    await push(again)
    expect(again.error).toBe('')
    expect(await online(again)).toBe('six')
  })

  it('a closing page can\'t write over another phone\'s copy, and sorts itself out at the next opening', async () => {
    let mine = 'one'
    let theirs = 'one'
    const [a, b] = await two(() => mine, () => theirs)
    theirs = 'theirs'
    await push(b)
    mine = 'mine'
    line = 'lost'
    asked = []
    await push(a, true) // a's own look is seconds old, so it does send
    expect(asked).toEqual(['PUT'])
    expect(await online(a)).toBe('theirs')
    line = 'ok'
    const opened = phone('a', () => mine)
    await push(opened)
    expect(opened.error).toBe('newer')

    // With nobody else there it lands, and the next opening says nothing of it.
    later()
    theirs = 'theirs-2'
    await push(b)
    line = 'lost'
    theirs = 'theirs-3'
    await push(b, true)
    line = 'ok'
    expect(await online(b)).toBe('theirs-3')
    theirs = 'theirs-4'
    const next = phone('b', () => theirs)
    await push(next)
    expect(next.error).toBe('')
    expect(await online(b)).toBe('theirs-4')
  })

  it('a page put away while a copy is on its way, then back: no alarm, and the latest goes up', async () => {
    let text = 'one'
    const a = phone('a', () => text)
    a.state.on = true
    await push(a)
    vi.advanceTimersByTime(2 * 60_000)
    text = 'two'
    between = async () => {
      text = 'three'
      await push(a, true) // there before "two" and the end of its look
    }
    await push(a)
    expect(a.error).toBe('')
    expect(await online(a)).toBe('three')

    // The other way round: the closing copy is the one refused. It waits, and goes by itself.
    const slow = phone('b', () => text)
    slow.adopt(a.state.code!, 1, 'LMB1.three')
    await slow.send(false)
    text = 'four'
    await push(slow)
    text = 'five'
    await push(a, true)
    expect(await online(a)).toBe('four')
    expect(a.error).toBe('')
    await vi.advanceTimersByTimeAsync(1e6)
    await settle()
    expect(a.error).toBe('newer') // and here it was another phone
  })

  it('two tabs taking turns are one phone, with no request to spare', async () => {
    let text = 'one'
    const a = phone('a', () => text)
    a.state.on = true
    await push(a)
    const b = phone('a', () => text)
    text = 'two'
    await push(b)
    asked = []
    text = 'three'
    await push(a)
    text = 'four'
    await push(b)
    text = 'five'
    await push(a, true)
    expect(asked).toEqual(['PUT', 'PUT', 'PUT'])
    expect([a.error, b.error, await online(a)]).toEqual(['', '', 'five'])
  })

  it.each(['backs up', 'is switched off and on'])('a tab closed before its answer came is no other phone when the next tab %s', async (how) => {
    let text = 'one'
    const b = phone('a', () => text)
    b.state.on = true
    await push(b)
    const a = phone('a', () => text)
    text = 'two'
    await push(a)
    text = 'three'
    await push(b)
    vi.advanceTimersByTime(20_000)
    line = 'lost'
    text = 'four' // stored, and the tab is gone before it hears so
    await push(a, true)
    expect(await online(b)).toBe('four')
    line = 'ok'
    vi.advanceTimersByTime(20_000) // b's own look is still trusted
    text = 'five'
    if (how === 'backs up') await push(b)
    else {
      b.setOn(false)
      b.setOn(true)
      await settle()
    }
    expect(b.error).toBe('')
    expect(await online(b)).toBe('five')
    expect(b.state.tryFp).toBeUndefined()
  })

  it('a copy so old the answer has no time in it is replaced as before', async () => {
    let text = 'one'
    const a = phone('a', () => text)
    a.state.on = true
    await push(a)
    later()
    strip = true
    for (const next of ['two', 'three']) {
      text = next
      await push(a)
      expect(a.error).toBe('')
      expect(await online(a)).toBe(next)
    }
    expect(a.state.at).toBeUndefined()
  })

  it('says 0 for the first copy, and a code restored mid-send starts clean', async () => {
    let text = 'one'
    const a = phone('a', () => text)
    a.state.on = true
    await push(a)
    const b = phone('b', () => 'elsewhere')
    b.state.on = true
    await push(b, true) // a brand-new code as the page closes
    expect(await online(b)).toBe('elsewhere')
    later()
    text = 'two'
    between = async () => a.adopt(b.state.code!, 1, 'LMB1.elsewhere')
    await push(a)
    asked = []
    text = 'three'
    await push(a, true)
    expect(asked).toEqual([]) // never looked at that code: not sure whose copy is there
    expect(await online(a)).toBe('elsewhere')
  })

  it('off or offline: nothing goes, and it goes once, later', async () => {
    let text = 'one'
    const a = phone('a', () => text)
    await push(a)
    expect(asked).toEqual([])
    a.setOn(true)
    await settle()
    expect(await online(a)).toBe('one')
    line = 'down'
    text = 'two'
    await push(a)
    expect(a.error).toBe('failed')
    line = 'ok'
    asked = []
    await vi.advanceTimersByTimeAsync(60_000)
    await settle()
    expect([a.error, await online(a), asked.filter((m) => m === 'PUT').length]).toEqual(['', 'two', 1])

    // Switched off between the look and the refusal: no second try.
    later()
    text = 'three'
    const other = phone('b', () => 'theirs')
    other.adopt(a.state.code!, 1, 'LMB1.two')
    between = async () => {
      await push(other)
      a.setOn(false)
    }
    asked = []
    await push(a)
    expect(asked).toEqual(['GET', 'GET', 'PUT', 'PUT'])
    expect(await online(a)).toBe('theirs')
  })

  it('a service that always refuses is asked twice, then left alone for a while', async () => {
    let text = 'one'
    const a = phone('a', () => text)
    a.state.on = true
    await push(a)
    const there = service
    service = async (req) => (req.method === 'PUT' ? Response.json({ error: 'moved', receivedAt: 5 }, { status: 409 }) : there(req))
    asked = []
    text = 'two'
    await push(a)
    await settle()
    expect(asked).toEqual(['PUT', 'GET', 'PUT'])
    service = there
    await vi.advanceTimersByTimeAsync(1e6)
    await settle()
    expect(await online(a)).toBe('two')
  })

  it('reads the new settings, and the old ones', () => {
    const two = fingerprint('a') + fingerprint('b')
    expect(readCloudState(JSON.stringify({ on: true, tryFp: two, at: 5 }))).toEqual({ code: null, on: true, last: 0, fp: '', tryFp: two, at: 5 })
    expect(readCloudState(JSON.stringify({ on: true, tryFp: fingerprint('a'), at: 'x' }))).toEqual({ code: null, on: true, last: 0, fp: '', tryFp: fingerprint('a') })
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
