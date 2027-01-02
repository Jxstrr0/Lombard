import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

const MIN_REM = 0.75

it('no text in the game is smaller than 12 px at the normal text size, and all of it follows the text size setting', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css'))
  const small: string[] = []
  for (const f of files) {
    for (const [line, n, unit] of readFileSync(path.join('src', f), 'utf8').matchAll(/font(?:-size)?:[^;]*?(\d*\.?\d+)(rem|px)[^;]*;/g)) {
      // The ?perf=1 overlay, and the one rule that is the text size setting.
      if (line.includes('ui-monospace') || line.includes('--text-scale')) continue
      if (unit === 'px' || Number(n) < MIN_REM) small.push(`${f}: ${line}`)
    }
  }
  expect(small).toEqual([])
})
