import type { HandwritingSample } from './types/sample'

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

export type PostSampleResult =
  | { ok: true; sampleId: string; created: boolean }
  | { ok: false; kind: 'network' | 'too_large' | 'invalid' | 'conflict' | 'server'; detail?: unknown }

/**
 * Sends a sample. Resending an identical body is safe (200 instead of 201), so callers retry
 * with the same body after a failure; a different body under the same sample_id gives 'conflict'.
 */
export async function postSample(sample: HandwritingSample): Promise<PostSampleResult> {
  let response: Response
  try {
    response = await apiFetch('/api/samples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sample),
    })
  } catch {
    return { ok: false, kind: 'network' }
  }
  if (response.status === 201 || response.status === 200) {
    return { ok: true, sampleId: sample.sample_id, created: response.status === 201 }
  }
  if (response.status === 413) return { ok: false, kind: 'too_large' }
  if (response.status === 409) return { ok: false, kind: 'conflict' }
  if (response.status === 422) {
    const detail = await response.json().then((b) => b?.detail, () => undefined)
    return { ok: false, kind: 'invalid', detail }
  }
  return { ok: false, kind: 'server' }
}
