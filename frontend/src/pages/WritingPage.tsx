import { useState } from 'react'
import { useNavigate } from 'react-router'
import CharacterTemplate from '../components/CharacterTemplate'
import StrokeOrder from '../components/StrokeOrder'
import type { KanaClass } from '../classes'
import { drawClass } from '../draw'
import HandwritingCanvas, { type Drawing } from '../handwriting/HandwritingCanvas'
import { buildSample, type Mode } from '../sample'
import { getSessionId } from '../session'
import { errorMessages, useSampleSubmission } from '../useSampleSubmission'
import { generateUuid } from '../writer'
import type { ResultState } from './ResultPage'

const buttonClass = 'rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50 disabled:opacity-50'

const headings: Record<Mode, string> = { exercise: 'Napisz znak z pamięci', collection: 'Przepisz znak' }

/** One writing task at a time; `mode` decides whether the reference glyph is shown (collection) or not (exercise). */
export default function WritingPage({ mode }: { mode: Mode }) {
  const navigate = useNavigate()
  const [kanaClass, setKanaClass] = useState<KanaClass>(() => drawClass(null))
  // Changing the key remounts the canvas: every sample gets a fresh recorder and clear count.
  const [canvasKey, setCanvasKey] = useState(0)
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const [showStrokes, setShowStrokes] = useState(false)
  const { sending, error, submit, discardBody, reset } = useSampleSubmission()

  const collection = mode === 'collection'

  const handleChange = (next: Drawing) => {
    discardBody()
    setDrawing(next)
  }

  const nextTask = () => {
    setKanaClass((previous) => drawClass(previous))
    setCanvasKey((k) => k + 1)
    setDrawing(null)
    setShowStrokes(false)
    reset()
  }

  const handleSubmit = async () => {
    if (!drawing) return
    const sampleId = await submit((writer) =>
      buildSample({
        drawing,
        kanaClass,
        mode,
        strokeOrderShown: collection && showStrokes,
        writer,
        sessionId: getSessionId(),
        sampleId: generateUuid(),
        createdAt: new Date().toISOString(),
      }),
    )
    if (sampleId === null) return
    const state: ResultState = { sampleId, expectedClassId: kanaClass.id, mode, drawing }
    navigate('/result', { state })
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
          onClick={handleSubmit}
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
