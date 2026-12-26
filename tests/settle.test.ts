import { afterEach, describe, expect, it, vi } from 'vitest'
import { Settle } from '../src/ui/components/settle'

afterEach(() => vi.useRealTimers())

describe('the second half of a double tap', () => {
  it('is ignored just after the screen changed, and a real second press is not', () => {
    vi.useFakeTimers()
    const settle = new Settle()
    const press = vi.fn()
    const button = settle.guard(press)
    button()
    settle.start()
    vi.advanceTimersByTime(150)
    button()
    expect(press).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(300)
    button()
    expect(press).toHaveBeenCalledTimes(2)
  })
})
