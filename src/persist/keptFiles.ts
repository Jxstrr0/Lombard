/**
 * Files that are downloaded once and kept on the phone between visits and
 * releases, in Cache Storage. A new release gives every file on the site new
 * dates, so the browser's own cache fetches them all again; this doesn't
 * (sounds since 1.13.0.0, customer and item models since 1.15.1.0).
 * With no Cache Storage, or a full phone, it is a plain fetch.
 */

/** Customers and items, at `...?v=<__MODELS_HASH__>`: a changed model changes the hash, so names can stay. */
export const MODEL_CACHE = 'lombard-models'

export async function fetchKept(cacheName: string, url: string): Promise<ArrayBuffer> {
  let cache: Cache | undefined
  let hit: Response | undefined
  try {
    cache = await caches.open(cacheName)
    hit = await cache.match(url)
  } catch {
    // no Cache Storage here: plain fetch
  }
  if (hit) return hit.arrayBuffer()
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  if (cache) void cache.put(url, res.clone()).catch(() => {})
  return res.arrayBuffer()
}

/** Drop the models kept from an older set (another `?v=`). Never throws. */
export async function dropOldModels(version: string): Promise<void> {
  try {
    const cache = await caches.open(MODEL_CACHE)
    for (const req of await cache.keys()) if (!req.url.endsWith(`?v=${version}`)) await cache.delete(req)
  } catch {
    // no Cache Storage here: nothing was kept
  }
}

/** The phone is full and a save was refused: the models make room for it. They can be downloaded again. */
export async function makeRoom(): Promise<void> {
  try {
    await caches.delete(MODEL_CACHE)
  } catch {
    // nothing to give back
  }
}
