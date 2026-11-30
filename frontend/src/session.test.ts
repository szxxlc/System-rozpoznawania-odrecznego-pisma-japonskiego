import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSessionId } from './session'

describe('getSessionId', () => {
  beforeEach(() => sessionStorage.clear())

  it('is stable within a tab and new after the storage is cleared', () => {
    const id = getSessionId()
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(getSessionId()).toBe(id)
    sessionStorage.clear()
    expect(getSessionId()).not.toBe(id)
  })

  it('falls back to memory when sessionStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const id = getSessionId()
    expect(getSessionId()).toBe(id)
    vi.restoreAllMocks()
  })
})
