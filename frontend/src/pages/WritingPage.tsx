import { useState } from 'react'
import { useNavigate } from 'react-router'
import type { KanaClass } from '../classes'
import { drawClass } from '../draw'
import { useT } from '../i18n/context'
import HandwritingCanvas, { type Drawing } from '../handwriting/HandwritingCanvas'
import { buildSample } from '../sample'
import { getSessionId } from '../session'
import { useSampleSubmission } from '../useSampleSubmission'
import { generateUuid } from '../writer'
import type { ResultState } from './ResultPage'

const buttonClass = 'rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50 disabled:opacity-50'


/** Exercise: one character at a time, written from memory (no reference glyph), then the AI result. */
export default function WritingPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const [kanaClass, setKanaClass] = useState<KanaClass>(() => drawClass(null))
  // Changing the key remounts the canvas: every sample gets a fresh recorder and clear count.
  const [canvasKey, setCanvasKey] = useState(0)
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const { sending, error, submit, discardBody, reset } = useSampleSubmission()

  const handleChange = (next: Drawing) => {
    discardBody()
    setDrawing(next)
  }

  const nextTask = () => {
    setKanaClass((previous) => drawClass(previous))
    setCanvasKey((k) => k + 1)
    setDrawing(null)
    reset()
  }

  const handleSubmit = async () => {
    if (!drawing) return
    const sampleId = await submit((writer) =>
      buildSample({
        drawing,
        kanaClass,
        mode: 'exercise',
        strokeOrderShown: false,
        writer,
        sessionId: getSessionId(),
        sampleId: generateUuid(),
        createdAt: new Date().toISOString(),
      }),
    )
    if (sampleId === null) return
    const state: ResultState = { sampleId, expectedClassId: kanaClass.id, mode: 'exercise', drawing }
    navigate('/result', { state })
  }
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{t.writing.title}</h1>
      <p>
        <span className="sr-only">{t.common.writeCharacter}</span>
        <span className="text-5xl font-bold">{kanaClass.romaji}</span>{' '}
        <span className="text-slate-700">({kanaClass.script})</span>
      </p>
      <div className="flex flex-col items-center gap-6 md:flex-row md:items-start">
        <div className="w-full">
          <HandwritingCanvas key={canvasKey} onChange={handleChange} />
          {import.meta.env.DEV && drawing && <CaptureSummary drawing={drawing} />}
        </div>
      </div>
      {error && (
        <p role="alert" className="font-medium text-red-700">
          {t.errors[error]}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!drawing || drawing.strokes.length === 0 || sending}
          className="rounded-xl bg-slate-900 px-5 py-2.5 font-medium text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {sending ? t.common.sending : t.common.send}
        </button>
        <button type="button" onClick={nextTask} disabled={sending} className={buttonClass}>
          {t.writing.skip}
        </button>
      </div>
    </section>
  )
}

// Development aid only: shows what was captured (also used by browser tests).
function CaptureSummary({ drawing }: { drawing: Drawing }) {
  const { t } = useT()
  const points = drawing.strokes.flatMap((s) => s.points)
  const pressure = points.at(-1)?.p
  return (
    <div className="mt-3 text-xs text-slate-600">
      <p>
        {t.writing.captureSummary(
          drawing.strokes.length,
          points.length,
          drawing.pointerType ? t.writing.pointerTypes[drawing.pointerType] : '—',
          pressure == null ? '—' : pressure.toFixed(2),
        )}
      </p>
      <pre hidden data-testid="drawing-json">
        {JSON.stringify(drawing)}
      </pre>
    </div>
  )
}
