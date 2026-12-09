import { beforeEach, describe, expect, it, vi } from 'vitest'
import { consentVersion } from './consent'
import {
  STORAGE_KEY,
  acceptConsent,
  generateUuid,
  getWriter,
  hasValidConsent,
  isPersistent,
  setConsentRecorded,
  withdrawConsent,
} from './writer'

beforeEach(() => {
  localStorage.clear()
  withdrawConsent()
})

describe('generateUuid', () => {
  it('produces lowercase v4 uuids matching the schema pattern', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 500; i++) {
      const id = generateUuid()
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      seen.add(id)
    }
    expect(seen.size).toBe(500)
  })
})

describe('writer storage', () => {
  it('has no consent initially', () => {
    expect(getWriter()).toBeNull()
    expect(hasValidConsent()).toBe(false)
  })

  it('keeps writer_id across accepts and stores the info', () => {
    const first = acceptConsent({ handedness: 'left', japanese_level: null }, 'pl')
    expect(hasValidConsent()).toBe(true)
    expect(first.consent_version).toBe(consentVersion)
    expect(getWriter()?.writer_info).toEqual({ handedness: 'left', japanese_level: null })
    const second = acceptConsent(null, 'pl')
    expect(second.writer_id).toBe(first.writer_id)
    expect(getWriter()?.writer_info).toBeNull()
  })

  it('rejects a different consent version', () => {
    acceptConsent(null, 'pl')
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored, consent_version: 'old' }))
    expect(hasValidConsent()).toBe(false)
  })

  it('withdraw clears the record and the next writer_id is new', () => {
    const first = acceptConsent(null, 'pl')
    withdrawConsent()
    expect(getWriter()).toBeNull()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(acceptConsent(null, 'pl').writer_id).not.toBe(first.writer_id)
  })

  it('a new acceptance is not recorded on the server yet; recording it is remembered', () => {
    expect(acceptConsent(null, 'pl').consent_recorded).toBe(false)
    setConsentRecorded(true)
    expect(getWriter()?.consent_recorded).toBe(true)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).consent_recorded).toBe(true)
    setConsentRecorded(false)
    expect(getWriter()?.consent_recorded).toBe(false)
  })

  it('accepting a new version resets the recorded flag but keeps writer_id', () => {
    const first = acceptConsent(null, 'pl')
    setConsentRecorded(true)
    expect(acceptConsent(null, 'pl').consent_recorded).toBe(false)
    expect(getWriter()?.writer_id).toBe(first.writer_id)
  })

  it('treats a record saved before the flag existed as not recorded', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ writer_id: 'w', consent_version: consentVersion, accepted_at: 'x', writer_info: null }),
    )
    expect(getWriter()?.consent_recorded).toBe(false)
    expect(hasValidConsent()).toBe(true)
  })

  it('setConsentRecorded does nothing without a writer', () => {
    setConsentRecorded(true)
    expect(getWriter()).toBeNull()
  })

  it('treats corrupt JSON as none', () => {
    localStorage.setItem(STORAGE_KEY, '{not json')
    expect(getWriter()).toBeNull()
    expect(hasValidConsent()).toBe(false)
  })

  it('falls back to memory when localStorage throws', () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
    try {
      const w = acceptConsent(null, 'pl')
      expect(isPersistent()).toBe(false)
      expect(hasValidConsent()).toBe(true)
      expect(getWriter()?.writer_id).toBe(w.writer_id)
      withdrawConsent()
      expect(hasValidConsent()).toBe(false)
    } finally {
      vi.restoreAllMocks()
    }
    expect(isPersistent()).toBe(true)
  })
})
