import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getSpeed, setSpeed } from './replaySpeed'

describe('replay speed storage', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('defaults to 1x, remembers the choice and ignores garbage', () => {
    expect(getSpeed()).toBe(1)
    setSpeed(4)
    expect(getSpeed()).toBe(4)
    localStorage.setItem('momo.reviewer.speed.v1', '3')
    expect(getSpeed()).toBe(1)
  })

  it('keeps the choice in memory when the storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    setSpeed(2)
    expect(getSpeed()).toBe(2)
  })
})
