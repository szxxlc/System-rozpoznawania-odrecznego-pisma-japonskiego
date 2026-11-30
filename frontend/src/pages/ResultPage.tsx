import { useLocation } from 'react-router'
import ButtonLink from '../components/ButtonLink'
import { classById } from '../classes'
import type { Drawing } from '../handwriting/HandwritingCanvas'
import type { Mode } from '../sample'

/** Router state passed by the writing page after a saved sample. */
export type ResultState = { sampleId: string; expectedClassId: number; mode: Mode; drawing: Drawing }

const routeFor: Record<Mode, string> = { exercise: '/write', collection: '/collect' }

// Skeleton: the prediction and feedback come with #13.
export default function ResultPage() {
  const state = useLocation().state as ResultState | null
  if (!state) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold">Wynik</h1>
        <p>Nie ma jeszcze żadnej zapisanej próbki. Wybierz tryb:</p>
        <div className="flex gap-3">
          <ButtonLink to="/write">Ćwiczenie</ButtonLink>
          <ButtonLink to="/collect">Zbieranie danych</ButtonLink>
        </div>
      </section>
    )
  }
  const { character, romaji } = classById(state.expectedClassId)
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Próbka zapisana</h1>
      <p>
        Znak do napisania: <span className="font-kana text-2xl">{character}</span> ({romaji})
      </p>
      <ButtonLink to={routeFor[state.mode]}>Następny znak</ButtonLink>
    </section>
  )
}
