import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { postConsent, postSample, type PostSampleResult } from './api'
import type { HandwritingSample } from './types/sample'
import { getWriter, setConsentRecorded, withdrawConsent, type Writer } from './writer'

export const errorMessages = {
  network: 'Nie udało się wysłać – sprawdź połączenie i spróbuj ponownie.',
  too_large: 'Zapis jest za duży – wyczyść pole i napisz znak ponownie.',
  invalid: 'Próbka ma niepoprawny format.',
  conflict: 'Coś poszło nie tak po stronie serwera – spróbuj ponownie.',
  no_consent: 'Nie udało się zapisać zgody – sprawdź połączenie i spróbuj ponownie.',
  server: 'Coś poszło nie tak po stronie serwera – spróbuj ponownie.',
} as const

export type SubmissionError = keyof typeof errorMessages

type SendResult = PostSampleResult | { ok: false; kind: 'withdrawn' }

/** Records the consent on the server and remembers locally whether that worked. */
async function recordConsent(writer: Writer): Promise<{ ok: true } | { ok: false; kind: 'no_consent' | 'withdrawn' }> {
  const result = await postConsent(writer)
  setConsentRecorded(result.ok)
  if (result.ok) return { ok: true }
  return { ok: false, kind: result.kind === 'conflict' ? 'withdrawn' : 'no_consent' }
}

/**
 * Sends a sample after making sure the server has the consent it requires. The consent is recorded first
 * when it is not confirmed yet; a 403 (the server does not know it after all) records it again and retries once.
 * The sample body is never changed, so resending is safe.
 */
async function sendSample(writer: Writer, sample: HandwritingSample): Promise<SendResult> {
  if (!writer.consent_recorded) {
    const consent = await recordConsent(writer)
    if (!consent.ok) return consent
  }
  const result = await postSample(sample)
  if (result.ok || result.kind !== 'no_consent') return result
  const consent = await recordConsent(writer)
  if (!consent.ok) return consent
  return postSample(sample)
}

/**
 * Submission of one sample at a time, shared by the exercise page and the collection series.
 * `submit` freezes the body of the first attempt: a retry resends exactly it (same sample_id and created_at, so the
 * backend treats it as a duplicate). Call `discardBody` when the drawing changes, since a new body needs a new
 * sample_id, and `reset` when moving on to another task. A withdrawn consent sends the writer back to the consent
 * screen, which returns to the current page afterwards.
 */
export function useSampleSubmission() {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<SubmissionError | null>(null)
  const lastSample = useRef<HandwritingSample | null>(null)

  const discardBody = () => {
    lastSample.current = null
  }

  const reset = () => {
    lastSample.current = null
    setError(null)
  }

  /** Resolves to the stored sample id, or null when nothing was stored (the reason is in `error`). */
  const submit = async (build: (writer: Writer) => HandwritingSample): Promise<string | null> => {
    const writer = getWriter()
    if (!writer) return null
    lastSample.current ??= build(writer)
    setSending(true)
    setError(null)
    const result = await sendSample(writer, lastSample.current)
    setSending(false)
    if (result.ok) return result.sampleId
    if (result.kind === 'withdrawn') {
      // The server knows this writer_id as withdrawn: forget it and ask for consent again (new writer_id).
      lastSample.current = null
      withdrawConsent()
      navigate('/', { state: { from: pathname + search, notice: 'withdrawn' } })
      return null
    }
    // A conflict means the id is taken, so resending the same body would conflict forever: build a new one.
    if (result.kind === 'conflict') lastSample.current = null
    if (result.kind === 'invalid') console.error('Sample rejected by the API:', result.detail)
    setError(result.kind)
    return null
  }

  return { sending, error, submit, discardBody, reset }
}
