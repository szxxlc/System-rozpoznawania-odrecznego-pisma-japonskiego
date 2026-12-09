import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearToken, decide, downloadExport, getSample, getToken, listExports, listSamples, previewExport, setToken } from './reviewApi'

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

  describe('export', () => {
    it('posts the filters as JSON and reads the preview', async () => {
      const fetchMock = mockFetch(200, { samples: 1 })

      const result = await previewExport('secret', { statuses: ['all'], writers: ['abc'] })

      expect(result).toEqual({ ok: true, data: { samples: 1 } })
      const [url, init] = fetchMock.mock.lastCall as unknown as [string, RequestInit]
      expect(url).toBe('/api/review/exports/preview')
      expect(init.method).toBe('POST')
      expect(JSON.parse(init.body as string)).toEqual({ statuses: ['all'], writers: ['abc'] })
      expect(init.headers).toMatchObject({ Authorization: 'Bearer secret', 'Content-Type': 'application/json' })
    })

    it('returns the blob with the filename from Content-Disposition, or a fallback', async () => {
      const respond = (disposition: string | null) =>
        vi.stubGlobal(
          'fetch',
          vi.fn(() =>
            Promise.resolve({
              ok: true,
              status: 200,
              blob: () => Promise.resolve(new Blob(['zip'])),
              headers: new Headers(disposition ? { 'Content-Disposition': disposition } : {}),
            }),
          ),
        )

      respond('attachment; filename="kana92-v1-20261201-abcd1234.zip"')
      const named = await downloadExport('t', {})
      expect(named.ok && named.data.filename).toBe('kana92-v1-20261201-abcd1234.zip')
      expect(named.ok && named.data.blob.size).toBe(3)

      respond(null)
      const fallback = await downloadExport('t', {})
      expect(fallback.ok && fallback.data.filename).toBe('export.zip')
    })

    it('lists the history and keeps the string detail of a 422', async () => {
      mockFetch(200, [{ id: 1 }])
      expect(await listExports('t')).toEqual({ ok: true, data: [{ id: 1 }] })

      mockFetch(422, { detail: 'no samples match the filters' })
      expect(await previewExport('t', {})).toEqual({ ok: false, kind: 'invalid', detail: ['no samples match the filters'] })
      mockFetch(401)
      expect(await listExports('t')).toEqual({ ok: false, kind: 'unauthorized' })
    })
  })
})
