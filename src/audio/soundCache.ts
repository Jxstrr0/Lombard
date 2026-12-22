/**
 * Sound files are downloaded once and kept on the phone between visits and
 * releases (Cache Storage `lombard-sounds`). A changed sound therefore needs a
 * new file name. With no Cache Storage, or a full phone, it is a plain fetch.
 */
export const SOUND_CACHE = 'lombard-sounds'

export async function fetchSound(url: string): Promise<ArrayBuffer> {
  let cache: Cache | undefined
  let hit: Response | undefined
  try {
    cache = await caches.open(SOUND_CACHE)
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
