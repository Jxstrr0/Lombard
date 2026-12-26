import { afterEach, describe, expect, it, vi } from 'vitest'
import { Settle } from '../src/ui/components/settle'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the second half of a double tap', () => {
  it.each([16, 300])('is ignored just after the screen changed, and a real second press is not (a frame every %i ms)', (frame) => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, frame))
    const settle = new Settle()
    const press = vi.fn()
    const button = settle.guard(press)
    button()
    settle.start()
    vi.advanceTimersByTime(frame * 2 + 150)
    button()
    expect(press).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(300)
    button()
    expect(press).toHaveBeenCalledTimes(2)
  })
})
