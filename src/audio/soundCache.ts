/**
 * Sound files are downloaded once and kept on the phone between visits and
 * releases (Cache Storage `lombard-sounds`, persist/keptFiles.ts). A changed
 * sound therefore needs a new file name.
 */
import { fetchKept } from '../persist/keptFiles'

export const SOUND_CACHE = 'lombard-sounds'

export function fetchSound(url: string): Promise<ArrayBuffer> {
  return fetchKept(SOUND_CACHE, url)
}
