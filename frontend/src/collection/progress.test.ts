import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearProgress, loadProgress, PROGRESS_KEY, saveProgress, type Progress } from './progress'

const progress: Progress = {
  version: 1,
  plan: [3, 1, 2],
  index: 1,
  repetitions: 1,
  savedCount: 1,
  skippedCount: 0,
  startedAt: '2026-01-01T00:00:00.000Z',
}

beforeEach(() => {
  clearProgress()
  localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('collection progress', () => {
  it('is none at first', () => {
    expect(loadProgress()).toBeNull()
  })

  it('saves, loads and clears', () => {
    saveProgress(progress)
    expect(JSON.parse(localStorage.getItem(PROGRESS_KEY)!)).toEqual(progress)
    expect(loadProgress()).toEqual(progress)
    clearProgress()
    expect(loadProgress()).toBeNull()
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull()
  })

  it.each([
    ['not json', '{oops'],
    ['wrong version', JSON.stringify({ ...progress, version: 2 })],
    ['index past the plan', JSON.stringify({ ...progress, index: 4 })],
    ['missing fields', JSON.stringify({ version: 1 })],
  ])('treats a corrupt value (%s) as none', (_name, raw) => {
    localStorage.setItem(PROGRESS_KEY, raw)
    expect(loadProgress()).toBeNull()
  })

  it('falls back to memory when the storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    saveProgress(progress)
    expect(loadProgress()).toEqual(progress)
    clearProgress()
    expect(loadProgress()).toBeNull()
  })
})
