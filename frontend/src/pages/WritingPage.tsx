import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import CharacterTemplate from '../components/CharacterTemplate'
import StrokeOrder from '../components/StrokeOrder'
import { postConsent, postSample, type PostSampleResult } from '../api'
import type { KanaClass } from '../classes'
import { drawClass } from '../draw'
import HandwritingCanvas, { type Drawing } from '../handwriting/HandwritingCanvas'
import { buildSample, type Mode } from '../sample'
import { getSessionId } from '../session'
import type { HandwritingSample } from '../types/sample'
import { generateUuid, getWriter, setConsentRecorded, withdrawConsent, type Writer } from '../writer'
import type { ResultState } from './ResultPage'

const buttonClass = 'rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50 disabled:opacity-50'

const errorMessages = {
  network: 'Nie udało się wysłać – sprawdź połączenie i spróbuj ponownie.',
  too_large: 'Zapis jest za duży – wyczyść pole i napisz znak ponownie.',
  invalid: 'Próbka ma niepoprawny format.',
  conflict: 'Coś poszło nie tak po stronie serwera – spróbuj ponownie.',
  no_consent: 'Nie udało się zapisać zgody – sprawdź połączenie i spróbuj ponownie.',
  server: 'Coś poszło nie tak po stronie serwera – spróbuj ponownie.',
} as const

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

const headings: Record<Mode, string> = { exercise: 'Napisz znak z pamięci', collection: 'Przepisz znak' }

/** One writing task at a time; `mode` decides whether the reference glyph is shown (collection) or not (exercise). */
export default function WritingPage({ mode }: { mode: Mode }) {
  const navigate = useNavigate()
  const [kanaClass, setKanaClass] = useState<KanaClass>(() => drawClass(null))
  // Changing the key remounts the canvas: every sample gets a fresh recorder and clear count.
  const [canvasKey, setCanvasKey] = useState(0)
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const [showStrokes, setShowStrokes] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<keyof typeof errorMessages | null>(null)
  // Body of the last attempt. A retry resends exactly it (same sample_id and created_at, so the backend
  // treats it as a duplicate); drawing anything new drops it, since a new body needs a new sample_id.
  const lastSample = useRef<HandwritingSample | null>(null)

  const collection = mode === 'collection'

  const handleChange = (next: Drawing) => {
    lastSample.current = null
    setDrawing(next)
  }

  const nextTask = () => {
    setKanaClass((previous) => drawClass(previous))
    setCanvasKey((k) => k + 1)
    setDrawing(null)
    setShowStrokes(false)
    setError(null)
    lastSample.current = null
  }

  const submit = async () => {
    const writer = getWriter()
    if (!drawing || !writer) return
    lastSample.current ??= buildSample({
      drawing,
      kanaClass,
      mode,
      strokeOrderShown: collection && showStrokes,
      writer,
      sessionId: getSessionId(),
      sampleId: generateUuid(),
      createdAt: new Date().toISOString(),
    })
    const sample = lastSample.current
    setSending(true)
    setError(null)
    const result = await sendSample(writer, sample)
    setSending(false)
    if (result.ok) {
      const state: ResultState = { sampleId: result.sampleId, expectedClassId: kanaClass.id, mode, drawing }
      navigate('/result', { state })
      return
    }
    if (result.kind === 'withdrawn') {
      // The server knows this writer_id as withdrawn: forget it and ask for consent again (new writer_id).
      lastSample.current = null
      withdrawConsent()
      navigate('/', { state: { from: collection ? '/collect' : '/write', notice: 'withdrawn' } })
      return
    }
    // A conflict means the id is taken, so resending the same body would conflict forever: build a new one.
    if (result.kind === 'conflict') lastSample.current = null
    if (result.kind === 'invalid') console.error('Sample rejected by the API:', result.detail)
    setError(result.kind)
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{headings[mode]}</h1>
      <p>
        <span className="sr-only">Napisz znak: </span>
        <span className="text-5xl font-bold">{kanaClass.romaji}</span>{' '}
        <span className="text-slate-700">({kanaClass.script})</span>
      </p>
      <div className="flex flex-col items-center gap-6 md:flex-row md:items-start">
        {collection && <CharacterTemplate classId={kanaClass.id} />}
        <div className="w-full">
          <HandwritingCanvas key={canvasKey} onChange={handleChange} />
          {import.meta.env.DEV && drawing && <CaptureSummary drawing={drawing} />}
        </div>
      </div>
      {collection && (
        <>
          <button
            type="button"
            aria-pressed={showStrokes}
            onClick={() => setShowStrokes((v) => !v)}
            className={buttonClass}
          >
            {showStrokes ? 'Ukryj kolejność kresek' : 'Pokaż kolejność kresek'}
          </button>
          {showStrokes && (
            <div>
              <StrokeOrder classId={kanaClass.id} />
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="font-medium text-red-700">
          {errorMessages[error]}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={!drawing || drawing.strokes.length === 0 || sending}
          className="rounded-xl bg-slate-900 px-5 py-2.5 font-medium text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {sending ? 'Wysyłanie…' : 'Wyślij'}
        </button>
        <button type="button" onClick={nextTask} disabled={sending} className={buttonClass}>
          Pomiń znak
        </button>
      </div>
    </section>
  )
}

// Development aid only: shows what was captured (also used by browser tests).
function CaptureSummary({ drawing }: { drawing: Drawing }) {
  const points = drawing.strokes.flatMap((s) => s.points)
  const pressure = points.at(-1)?.p
  return (
    <div className="mt-3 text-xs text-slate-600">
      <p>
        Kreski: {drawing.strokes.length} · punkty: {points.length} · urządzenie: {drawing.pointerType ?? '—'} ·
        nacisk: {pressure == null ? '—' : pressure.toFixed(2)}
      </p>
      <pre hidden data-testid="drawing-json">
        {JSON.stringify(drawing)}
      </pre>
    </div>
  )
}
