import { describe, expect, it, vi } from 'vitest'
import { API_BASE, getHealth } from './api'

function mockFetch(impl: () => Promise<unknown>) {
  const fn = vi.fn(impl)
  vi.stubGlobal('fetch', fn)
  return fn
}

const json = (body: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) })

describe('api client', () => {
  it('uses same origin by default', () => {
    expect(API_BASE).toBe('')
  })

  it('getHealth is true when the API reports ok', async () => {
    const fetchMock = mockFetch(() => json({ status: 'ok' }))
    expect(await getHealth()).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/health', undefined)
  })

  it('getHealth is false on a non-ok response', async () => {
    mockFetch(() => json({ status: 'ok' }, false))
    expect(await getHealth()).toBe(false)
  })

  it('getHealth is false when the status is not ok', async () => {
    mockFetch(() => json({ status: 'broken' }))
    expect(await getHealth()).toBe(false)
  })

  it('getHealth is false on a network error', async () => {
    mockFetch(() => Promise.reject(new TypeError('network')))
    expect(await getHealth()).toBe(false)
  })
})
