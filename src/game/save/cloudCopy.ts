/**
 * The cloud copy (persist/cloud.ts): all three career slots in one line of
 * text, each slot's own LMB1. save code, joined by "$" (which no code holds).
 * An empty slot is written "LMB1.0", which no real code is. Reading it back
 * runs every part through decodeSaveCode, so a cloud copy gets every check a
 * pasted code does (checksum, size, migrations and the state guards).
 *
 * Pure: no DOM, no storage.
 */
import { t } from '../../data/strings'
import type { GameState } from '../state'
import { decodeSaveCode, encodeSaveCode, SAVE_CODE_PREFIX, SaveCodeError } from './code'

const JOIN = '$'
const EMPTY = `${SAVE_CODE_PREFIX}0`
export const CLOUD_SLOTS = 3

/** The three slots (null for an empty one) as one cloud copy, or null when every slot is empty. */
export function joinSlots(states: readonly (GameState | null)[]): string | null {
  const parts: string[] = []
  for (let i = 0; i < CLOUD_SLOTS; i++) {
    const s = states[i] ?? null
    parts.push(s ? encodeSaveCode(s) : EMPTY)
  }
  return parts.every((p) => p === EMPTY) ? null : parts.join(JOIN)
}

/** Read a cloud copy: exactly three parts, each a checked save code or the empty mark. Throws SaveCodeError. */
export function readSlots(text: string): (GameState | null)[] {
  const parts = typeof text === 'string' ? text.trim().split(JOIN) : []
  if (parts.length !== CLOUD_SLOTS) throw new SaveCodeError(t('cloud.wrongShape'))
  const out = parts.map((part) => (part === EMPTY ? null : decodeSaveCode(part)))
  if (out.every((s) => s === null)) throw new SaveCodeError(t('cloud.wrongShape'))
  return out
}
