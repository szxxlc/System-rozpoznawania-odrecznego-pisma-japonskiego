import { describe, expect, it } from 'vitest'
import { activeClasses } from './classes'
import { drawClass } from './draw'

describe('drawClass', () => {
  it('never repeats the previous class', () => {
    let current = drawClass(null)
    for (let i = 0; i < 500; i++) {
      const next = drawClass(current)
      expect(next.id).not.toBe(current.id)
      current = next
    }
  })

  it('covers all active classes over many draws', () => {
    const seen = new Set<number>()
    let current = drawClass(null)
    for (let i = 0; i < 5000; i++) {
      current = drawClass(current)
      seen.add(current.id)
    }
    expect(seen.size).toBe(activeClasses.length)
  })

  it('uses the injected random number', () => {
    expect(drawClass(null, () => 0)).toBe(activeClasses[0])
    expect(drawClass(activeClasses[0], () => 0)).toBe(activeClasses[1])
    expect(drawClass(null, () => 0.999999)).toBe(activeClasses.at(-1))
  })
})
