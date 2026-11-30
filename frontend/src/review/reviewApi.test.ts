import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearToken, decide, getSample, getToken, listSamples, setToken } from './reviewApi'

function mockFetch(status: number, body: unknown = {}) {
  const fn = vi.fn(() => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) }))
  vi.stubGlobal('fetch', fn)
  return fn
}

const decision = { status: 'verified', verified_class_id: 3, usable_for_training: true, notes: null } as const

describe('reviewApi', () => {
  beforeEach(() => sessionStorage.clear())

  it('sends the Bearer token and only the set filters', async () => {
    const fetchMock = mockFetch(200, { total: 0, items: [] })

    const result = await listSamples('secret', { expected_class_id: '5', status: 'verified', mode: '' }, 50)

    expect(result).toEqual({ ok: true, data: { total: 0, items: [] } })
    const [url, init] = fetchMock.mock.lastCall as unknown as [string, RequestInit]
    expect(url).toBe('/api/review/samples?expected_class_id=5&status=verified&limit=50&offset=50')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer secret' })
  })

  it('posts a decision as JSON with the token', async () => {
    const fetchMock = mockFetch(200, { status: 'verified' })

    await decide('secret', 'id/1', decision)

    const [url, init] = fetchMock.mock.lastCall as unknown as [string, RequestInit]
    expect(url).toBe('/api/review/samples/id%2F1')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual(decision)
    expect(init.headers).toMatchObject({ Authorization: 'Bearer secret', 'Content-Type': 'application/json' })
  })

  it('maps response codes to result kinds', async () => {
    mockFetch(401, { detail: 'invalid reviewer token' })
    expect(await getSample('x', 'a')).toEqual({ ok: false, kind: 'unauthorized' })

    mockFetch(404, { detail: 'not found' })
    expect(await listSamples('x', {})).toEqual({ ok: false, kind: 'disabled' })

    mockFetch(404, { detail: 'sample not found' })
    expect(await getSample('x', 'a')).toEqual({ ok: false, kind: 'not_found' })

    mockFetch(422, { detail: ['review/status: bad'] })
    expect(await decide('x', 'a', decision)).toEqual({ ok: false, kind: 'invalid', detail: ['review/status: bad'] })

    mockFetch(500)
    expect(await getSample('x', 'a')).toEqual({ ok: false, kind: 'server' })

    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')))
    expect(await getSample('x', 'a')).toEqual({ ok: false, kind: 'network' })
  })

  it('keeps the token in sessionStorage under momo.reviewer.v1 until cleared', () => {
    expect(getToken()).toBeNull()
    setToken('abc')
    expect(sessionStorage.getItem('momo.reviewer.v1')).toBe('abc')
    expect(getToken()).toBe('abc')
    clearToken()
    expect(getToken()).toBeNull()
  })
})
