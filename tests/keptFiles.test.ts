import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dropOldModels, fetchKept, makeRoom, MODEL_CACHE } from '../src/persist/keptFiles'

/** Just enough Cache Storage: one map of address to bytes per cache. */
function fakeCaches() {
  const all = new Map<string, Map<string, ArrayBuffer>>()
  return {
    all,
    open: async (name: string) => {
      const c = all.get(name) ?? new Map<string, ArrayBuffer>()
      all.set(name, c)
      return {
        match: async (url: string) => (c.has(url) ? new Response(c.get(url)) : undefined),
        put: async (url: string, r: Response) => void c.set(url, await r.arrayBuffer()),
        keys: async () => [...c.keys()].map((url) => ({ url })),
        delete: async (req: { url: string }) => c.delete(req.url),
      }
    },
    delete: async (name: string) => all.delete(name),
  }
}

const url = 'https://game.test/assets/customers/vera.glb'
let fetched: string[]

beforeEach(() => {
  fetched = []
  vi.stubGlobal('fetch', async (u: string) => {
    fetched.push(u)
    return new Response(new Uint8Array([1, 2, 3]))
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('models kept between releases (1.15.1.0)', () => {
  it('downloads a model once, and again only when its version changes; the old one goes', async () => {
    const caches = fakeCaches()
    vi.stubGlobal('caches', caches)
    expect((await fetchKept(MODEL_CACHE, `${url}?v=aaa`)).byteLength).toBe(3)
    await vi.waitFor(() => expect(caches.all.get(MODEL_CACHE)!.size).toBe(1))
    expect((await fetchKept(MODEL_CACHE, `${url}?v=aaa`)).byteLength).toBe(3)
    expect(fetched).toHaveLength(1)
    await fetchKept(MODEL_CACHE, `${url}?v=bbb`)
    expect(fetched).toHaveLength(2)
    await vi.waitFor(() => expect(caches.all.get(MODEL_CACHE)!.size).toBe(2))
    await dropOldModels('bbb')
    expect([...caches.all.get(MODEL_CACHE)!.keys()]).toEqual([`${url}?v=bbb`])
    await makeRoom()
    expect(caches.all.has(MODEL_CACHE)).toBe(false)
  })

  it('is a plain download without Cache Storage', async () => {
    vi.stubGlobal('caches', undefined)
    await fetchKept(MODEL_CACHE, url)
    await fetchKept(MODEL_CACHE, url)
    expect(fetched).toHaveLength(2)
    await expect(dropOldModels('x')).resolves.toBeUndefined()
    await expect(makeRoom()).resolves.toBeUndefined()
  })
})
