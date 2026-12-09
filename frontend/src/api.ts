import type { HandwritingSample } from './types/sample'
import type { Writer } from './writer'

export const API_BASE: string = import.meta.env.VITE_API_URL ?? ''

export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${API_BASE}${path}`, init)
}

export async function getHealth(): Promise<boolean> {
  try {
    const response = await apiFetch('/api/health')
    if (!response.ok) return false
    const body = await response.json()
    return body?.status === 'ok'
  } catch {
    return false
  }
}

/** POSTs a JSON body; null means the request never got an answer (network error). */
async function postJson(path: string, body: unknown): Promise<Response | null> {
  try {
    return await apiFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return null
  }
}

export type PostSampleResult =
  | { ok: true; sampleId: string; created: boolean }
  | { ok: false; kind: 'network' | 'too_large' | 'invalid' | 'conflict' | 'no_consent' | 'server'; detail?: unknown }

/**
 * Sends a sample. Resending an identical body is safe (200 instead of 201), so callers retry
 * with the same body after a failure; a different body under the same sample_id gives 'conflict'.
 */
export async function postSample(sample: HandwritingSample): Promise<PostSampleResult> {
  const response = await postJson('/api/samples', sample)
  if (!response) return { ok: false, kind: 'network' }
  if (response.status === 201 || response.status === 200) {
    return { ok: true, sampleId: sample.sample_id, created: response.status === 201 }
  }
  if (response.status === 413) return { ok: false, kind: 'too_large' }
  if (response.status === 403) return { ok: false, kind: 'no_consent' }
  if (response.status === 409) return { ok: false, kind: 'conflict' }
  if (response.status === 422) {
    const detail = await response.json().then((b) => b?.detail, () => undefined)
    return { ok: false, kind: 'invalid', detail }
  }
  return { ok: false, kind: 'server' }
}

export type PostConsentResult =
  | { ok: true }
  | { ok: false; kind: 'network' | 'invalid' | 'conflict' | 'server' }

/** Records the writer's consent on the server (201, or 200 when it is already there); 'conflict' = withdrawn. */
export async function postConsent(writer: Writer): Promise<PostConsentResult> {
  const response = await postJson('/api/consents', {
    writer_id: writer.writer_id,
    consent_version: writer.consent_version,
    accepted_at: writer.accepted_at,
    // omitted for records saved before the language was kept
    ...(writer.consent_language && { language: writer.consent_language }),
  })
  if (!response) return { ok: false, kind: 'network' }
  if (response.status === 201 || response.status === 200) return { ok: true }
  if (response.status === 409) return { ok: false, kind: 'conflict' }
  if (response.status === 422) return { ok: false, kind: 'invalid' }
  return { ok: false, kind: 'server' }
}

export type WithdrawalResult = { ok: true } | { ok: false; kind: 'network' | 'invalid' | 'server' }

/** Withdraws every consent of the writer on the server; repeating it is harmless. */
export async function postConsentWithdrawal(writerId: string): Promise<WithdrawalResult> {
  const response = await postJson('/api/consents/withdraw', { writer_id: writerId })
  if (!response) return { ok: false, kind: 'network' }
  if (response.status === 200) return { ok: true }
  if (response.status === 422) return { ok: false, kind: 'invalid' }
  return { ok: false, kind: 'server' }
}

export type Inference = NonNullable<HandwritingSample['inference']>
export type Feedback = NonNullable<HandwritingSample['feedback']>

export type PostPredictResult =
  | { ok: true; inference: Inference }
  | { ok: false; kind: 'not_found' | 'failed' | 'network' | 'server' }

/** Asks the server to recognise a stored sample; the answer is stored once, so repeating the call is safe. */
export async function postPredict(sampleId: string): Promise<PostPredictResult> {
  const response = await postJson(`/api/samples/${encodeURIComponent(sampleId)}/predict`, {})
  if (!response) return { ok: false, kind: 'network' }
  if (response.status === 200) return { ok: true, inference: await response.json() }
  if (response.status === 404) return { ok: false, kind: 'not_found' }
  if (response.status === 503) return { ok: false, kind: 'failed' }
  return { ok: false, kind: 'server' }
}

export type PostFeedbackResult =
  | { ok: true; feedback: Feedback }
  | { ok: false; kind: 'no_prediction' | 'conflict' | 'not_found' | 'invalid' | 'network' | 'server' }

/**
 * Records the writer's final decision. Resending the same decision is safe (200);
 * 'no_prediction' = predict first, 'conflict' = a different decision is already stored.
 */
export async function postFeedback(sampleId: string, userFinalMarkedCorrect: boolean): Promise<PostFeedbackResult> {
  const response = await postJson(`/api/samples/${encodeURIComponent(sampleId)}/feedback`, {
    user_final_marked_correct: userFinalMarkedCorrect,
  })
  if (!response) return { ok: false, kind: 'network' }
  if (response.status === 200) return { ok: true, feedback: await response.json() }
  if (response.status === 404) return { ok: false, kind: 'not_found' }
  if (response.status === 422) return { ok: false, kind: 'invalid' }
  if (response.status === 409) {
    const detail = await response.json().then((b) => b?.detail, () => undefined)
    return { ok: false, kind: detail === 'sample has no prediction yet' ? 'no_prediction' : 'conflict' }
  }
  return { ok: false, kind: 'server' }
}

export type LookupResult =
  | { ok: true; writerId: string }
  | { ok: false; kind: 'not_found' | 'ambiguous' | 'invalid' | 'network' | 'server' }

/** Finds the writer behind a participant code (12 hex digits, see normalizeCode); POST keeps the code out of URLs. */
export async function postWriterLookup(code: string): Promise<LookupResult> {
  const response = await postJson('/api/writers/lookup', { code })
  if (!response) return { ok: false, kind: 'network' }
  if (response.status === 200) return { ok: true, writerId: (await response.json()).writer_id }
  if (response.status === 404) return { ok: false, kind: 'not_found' }
  if (response.status === 409) return { ok: false, kind: 'ambiguous' }
  if (response.status === 422) return { ok: false, kind: 'invalid' }
  return { ok: false, kind: 'server' }
}

/** Class ids the writer has already written, from the samples of all devices; null when the request failed. */
export async function postWriterProgress(writerId: string): Promise<number[] | null> {
  const response = await postJson('/api/writers/progress', { writer_id: writerId })
  if (!response || response.status !== 200) return null
  const body = await response.json().catch(() => null)
  return Array.isArray(body?.class_ids) ? body.class_ids : null
}
