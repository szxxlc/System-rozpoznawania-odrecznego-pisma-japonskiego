import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { classes } from './classes'
import { buildSample } from './sample'
import { consentPosts, mockFetch, sentBodies, submissions } from './test-helpers'
import { useSampleSubmission } from './useSampleSubmission'
import { acceptConsent, generateUuid, getWriter, withdrawConsent, type Writer } from './writer'

const drawing = {
  strokes: [{ points: [{ x: 1, y: 2, t: 0, p: 0.5 }] }],
  canvas: { width_css_px: 360, height_css_px: 360, device_pixel_ratio: 1 },
  pointerType: 'mouse' as const,
  clearCount: 0,
}

const build = (writer: Writer) =>
  buildSample({
    drawing,
    kanaClass: classes[0],
    mode: 'collection',
    strokeOrderShown: true,
    writer,
    sessionId: generateUuid(),
    sampleId: generateUuid(),
    createdAt: new Date().toISOString(),
  })

const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>

beforeEach(() => {
  localStorage.clear()
  withdrawConsent()
  acceptConsent(null, 'pl')
})

describe('useSampleSubmission', () => {
  it('records the consent first and resolves to the stored sample id', async () => {
    const fetchMock = mockFetch(201)
    const { result } = renderHook(() => useSampleSubmission(), { wrapper })

    let id: string | null = null
    await act(async () => {
      id = await result.current.submit(build)
    })

    const [body] = sentBodies(fetchMock)
    expect(id).toBe(body.sample_id)
    const urls = (fetchMock.mock.calls as unknown as [string][]).map(([url]) => url)
    expect(urls.indexOf('/api/consents')).toBeLessThan(urls.indexOf('/api/samples'))
    expect(getWriter()?.consent_recorded).toBe(true)
  })

  it('resends the identical body after a failure and builds a new one after discardBody', async () => {
    const fetchMock = mockFetch(['network', 'network', 201])
    const { result } = renderHook(() => useSampleSubmission(), { wrapper })

    await act(async () => {
      expect(await result.current.submit(build)).toBeNull()
    })
    await waitFor(() => expect(result.current.error).toBe('network'))
    await act(async () => {
      await result.current.submit(build)
    })
    act(() => result.current.discardBody())
    await act(async () => {
      expect(await result.current.submit(build)).not.toBeNull()
    })

    const [first, second, third] = sentBodies(fetchMock)
    expect(second).toEqual(first)
    expect(third.sample_id).not.toBe(first.sample_id)
    expect(consentPosts(fetchMock)).toHaveLength(1)
    expect(submissions(fetchMock)).toHaveLength(3)
  })

  it('clears the error with reset', async () => {
    mockFetch(500)
    const { result } = renderHook(() => useSampleSubmission(), { wrapper })

    await act(async () => {
      await result.current.submit(build)
    })
    expect(result.current.error).toBe('server')
    act(() => result.current.reset())
    expect(result.current.error).toBeNull()
  })
})
