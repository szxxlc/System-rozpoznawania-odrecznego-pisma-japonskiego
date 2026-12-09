import { describe, expect, it, vi } from 'vitest'
import { API_BASE, getHealth, postConsent, postConsentWithdrawal, postFeedback, postPredict, postSample } from './api'
import type { HandwritingSample } from './types/sample'
import type { Writer } from './writer'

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

describe('postSample', () => {
  const sample = { sample_id: 'abc' } as HandwritingSample
  const reply = (status: number, body: unknown = {}) =>
    mockFetch(() => Promise.resolve({ status, json: () => Promise.resolve(body) }))

  it('posts the sample as JSON', async () => {
    const fetchMock = reply(201)
    await postSample(sample)
    expect(fetchMock).toHaveBeenCalledWith('/api/samples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sample),
    })
  })

  it('maps 201 to created and 200 to an identical resend', async () => {
    reply(201)
    expect(await postSample(sample)).toEqual({ ok: true, sampleId: 'abc', created: true })
    reply(200)
    expect(await postSample(sample)).toEqual({ ok: true, sampleId: 'abc', created: false })
  })

  it.each([
    [413, 'too_large'],
    [403, 'no_consent'],
    [409, 'conflict'],
    [500, 'server'],
    [503, 'server'],
  ])('maps %i to %s', async (status, kind) => {
    reply(status)
    expect(await postSample(sample)).toEqual({ ok: false, kind })
  })

  it('maps 422 to invalid with the detail', async () => {
    reply(422, { detail: ['bad'] })
    expect(await postSample(sample)).toEqual({ ok: false, kind: 'invalid', detail: ['bad'] })
  })

  it('maps a network error', async () => {
    mockFetch(() => Promise.reject(new TypeError('network')))
    expect(await postSample(sample)).toEqual({ ok: false, kind: 'network' })
  })
})

describe('postConsent', () => {
  const writer = {
    writer_id: 'w1',
    consent_version: '2',
    accepted_at: '2026-05-01T10:00:00.000Z',
    consent_recorded: false,
    writer_info: { handedness: 'left', japanese_level: null },
  } as Writer
  const reply = (status: number) => mockFetch(() => Promise.resolve({ status, json: () => Promise.resolve({}) }))

  it('posts only the id, version and acceptance time', async () => {
    const fetchMock = reply(201)
    await postConsent(writer)
    expect(fetchMock).toHaveBeenCalledWith('/api/consents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ writer_id: 'w1', consent_version: '2', accepted_at: '2026-05-01T10:00:00.000Z' }),
    })
  })

  it('sends the language of the accepted consent text', async () => {
    const fetchMock = reply(201)
    await postConsent({ ...writer, consent_language: 'en' })
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({
      writer_id: 'w1',
      consent_version: '2',
      accepted_at: '2026-05-01T10:00:00.000Z',
      language: 'en',
    })
  })

  it.each([
    [201, { ok: true }],
    [200, { ok: true }],
    [409, { ok: false, kind: 'conflict' }],
    [422, { ok: false, kind: 'invalid' }],
    [500, { ok: false, kind: 'server' }],
  ])('maps %i', async (status, expected) => {
    reply(status)
    expect(await postConsent(writer)).toEqual(expected)
  })

  it('maps a network error', async () => {
    mockFetch(() => Promise.reject(new TypeError('network')))
    expect(await postConsent(writer)).toEqual({ ok: false, kind: 'network' })
  })
})

describe('postConsentWithdrawal', () => {
  const reply = (status: number) => mockFetch(() => Promise.resolve({ status, json: () => Promise.resolve({}) }))

  it('posts the writer id', async () => {
    const fetchMock = reply(200)
    await postConsentWithdrawal('w1')
    expect(fetchMock).toHaveBeenCalledWith('/api/consents/withdraw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ writer_id: 'w1' }),
    })
  })

  it.each([
    [200, { ok: true }],
    [422, { ok: false, kind: 'invalid' }],
    [503, { ok: false, kind: 'server' }],
  ])('maps %i', async (status, expected) => {
    reply(status)
    expect(await postConsentWithdrawal('w1')).toEqual(expected)
  })

  it('maps a network error', async () => {
    mockFetch(() => Promise.reject(new TypeError('network')))
    expect(await postConsentWithdrawal('w1')).toEqual({ ok: false, kind: 'network' })
  })
})

describe('postPredict', () => {
  const reply = (status: number, body: unknown = {}) =>
    mockFetch(() => Promise.resolve({ status, json: () => Promise.resolve(body) }))
  const inference = { model_version: 'mock', predicted_class_id: 1, predicted_character: 'い', created_at: 'now' }

  it('posts to the predict endpoint and returns the inference on 200', async () => {
    const fetchMock = reply(200, inference)
    expect(await postPredict('abc')).toEqual({ ok: true, inference })
    expect(fetchMock.mock.calls[0]).toEqual(['/api/samples/abc/predict', expect.objectContaining({ method: 'POST' })])
  })

  it.each([
    [404, 'not_found'],
    [503, 'failed'],
    [500, 'server'],
  ])('maps %i to %s', async (status, kind) => {
    reply(status)
    expect(await postPredict('abc')).toEqual({ ok: false, kind })
  })

  it('maps a network error', async () => {
    mockFetch(() => Promise.reject(new TypeError('network')))
    expect(await postPredict('abc')).toEqual({ ok: false, kind: 'network' })
  })
})

describe('postFeedback', () => {
  const reply = (status: number, body: unknown = {}) =>
    mockFetch(() => Promise.resolve({ status, json: () => Promise.resolve(body) }))

  it('posts the decision and returns the feedback on 200', async () => {
    const feedback = { ai_marked_correct: false, user_final_marked_correct: true, created_at: 'now' }
    const fetchMock = reply(200, feedback)
    expect(await postFeedback('abc', true)).toEqual({ ok: true, feedback })
    expect(fetchMock).toHaveBeenCalledWith('/api/samples/abc/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_final_marked_correct: true }),
    })
  })

  it.each([
    [404, {}, 'not_found'],
    [422, {}, 'invalid'],
    [409, { detail: 'sample has no prediction yet' }, 'no_prediction'],
    [409, { detail: 'feedback already recorded with a different decision' }, 'conflict'],
    [500, {}, 'server'],
  ])('maps %i %j to %s', async (status, body, kind) => {
    reply(status, body)
    expect(await postFeedback('abc', true)).toEqual({ ok: false, kind })
  })

  it('maps a network error', async () => {
    mockFetch(() => Promise.reject(new TypeError('network')))
    expect(await postFeedback('abc', true)).toEqual({ ok: false, kind: 'network' })
  })
})
