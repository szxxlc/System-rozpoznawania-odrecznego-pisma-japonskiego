import { describe, expect, it } from 'vitest'
import { activeClasses } from '../classes'
import { parseRepetitions, planSeries } from './plan'

const ids = activeClasses.map((c) => c.id)

// Deterministic pseudo-random generator (mulberry32) so tests can use different "random" sources.
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('planSeries', () => {
  it('has every class exactly once per round', () => {
    const plan = planSeries(ids, 3, seeded(1))
    expect(plan).toHaveLength(ids.length * 3)
    for (let round = 0; round < 3; round++) {
      const slice = plan.slice(round * ids.length, (round + 1) * ids.length)
      expect([...slice].sort((a, b) => a - b)).toEqual(ids)
    }
  })

  it('has 92 entries for one round and 184 for two', () => {
    expect(planSeries(ids, 1, seeded(1))).toHaveLength(92)
    expect(planSeries(ids, 2, seeded(1))).toHaveLength(184)
  })

  it('never repeats a class directly, also across round boundaries', () => {
    for (let seed = 0; seed < 50; seed++) {
      const plan = planSeries(ids, 3, seeded(seed))
      plan.slice(1).forEach((id, i) => expect(id).not.toBe(plan[i]))
    }
  })

  it('avoids a repeat at the boundary even with a constant random source', () => {
    const plan = planSeries([1, 2, 3], 4, () => 0)
    plan.slice(1).forEach((id, i) => expect(id).not.toBe(plan[i]))
  })

  it('gives different orders for different random sources, and each round differs', () => {
    const a = planSeries(ids, 2, seeded(1))
    const b = planSeries(ids, 2, seeded(2))
    expect(a).not.toEqual(b)
    expect(a.slice(0, 92)).not.toEqual(a.slice(92))
  })

  it('is not in class order', () => {
    expect(planSeries(ids, 1, seeded(7))).not.toEqual(ids)
  })

  describe('with already written classes', () => {
    const written = new Set(ids.slice(0, 30))

    it('puts the missing classes first in the first round, then the written ones', () => {
      const plan = planSeries(ids, 1, seeded(5), written)
      expect(plan.slice(0, 62).every((id) => !written.has(id))).toBe(true)
      expect(plan.slice(62).every((id) => written.has(id))).toBe(true)
      expect([...plan].sort((a, b) => a - b)).toEqual(ids)
    })

    it('shuffles the missing classes instead of keeping their order', () => {
      const missing = planSeries(ids, 1, seeded(5), written).slice(0, 62)
      expect(missing).not.toEqual(ids.slice(30))
      expect(missing).not.toEqual(planSeries(ids, 1, seeded(6), written).slice(0, 62))
    })

    it('keeps later rounds as full shuffles of every class', () => {
      const plan = planSeries(ids, 2, seeded(5), written)
      expect([...plan.slice(92)].sort((a, b) => a - b)).toEqual(ids)
    })

    it('behaves as before when nothing is written', () => {
      expect(planSeries(ids, 2, seeded(5), new Set())).toEqual(planSeries(ids, 2, seeded(5)))
    })
  })
})

describe('parseRepetitions', () => {
  it.each([
    ['1', 1],
    ['2', 2],
    ['3', 3],
    ['4', 1],
    ['0', 1],
    ['abc', 1],
    ['', 1],
    [null, 1],
  ])('%s -> %s', (value, expected) => {
    expect(parseRepetitions(value)).toBe(expected)
  })
})
