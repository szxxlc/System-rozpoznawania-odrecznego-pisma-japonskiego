import { useState } from 'react'
import ButtonLink from '../components/ButtonLink'
import CharacterTemplate from '../components/CharacterTemplate'
import StrokeOrder from '../components/StrokeOrder'
import { activeClasses } from '../classes'
import HandwritingCanvas, { type Drawing } from '../handwriting/HandwritingCanvas'

export default function WritePage() {
  const [showStrokes, setShowStrokes] = useState(false)
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const demoClass = activeClasses[0]
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Napisz znak</h1>
      <div className="flex flex-col items-center gap-6 md:flex-row md:items-start">
        <CharacterTemplate classId={demoClass.id} />
        <div className="w-full">
          <HandwritingCanvas onChange={setDrawing} />
          {import.meta.env.DEV && drawing && <CaptureSummary drawing={drawing} />}
        </div>
      </div>
      <button
        type="button"
        aria-pressed={showStrokes}
        onClick={() => setShowStrokes((v) => !v)}
        className="rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50"
      >
        {showStrokes ? 'Ukryj kolejność kresek' : 'Pokaż kolejność kresek'}
      </button>
      {showStrokes && (
        <div>
          <StrokeOrder classId={demoClass.id} />
        </div>
      )}
      <div>
        <ButtonLink to="/result">Zobacz wynik</ButtonLink>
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
