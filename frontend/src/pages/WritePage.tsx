import { useState } from 'react'
import ButtonLink from '../components/ButtonLink'
import CharacterTemplate from '../components/CharacterTemplate'
import StrokeOrder from '../components/StrokeOrder'
import { activeClasses } from '../classes'

export default function WritePage() {
  const [showStrokes, setShowStrokes] = useState(false)
  const demoClass = activeClasses[0]
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Napisz znak</h1>
      <CharacterTemplate classId={demoClass.id} />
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
