import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { postFeedback, postPredict, type PostPredictResult } from '../api'
import ButtonLink from '../components/ButtonLink'
import CharacterTemplate from '../components/CharacterTemplate'
import { classById } from '../classes'
import StrokeReplay from '../handwriting/StrokeReplay'
import type { Drawing } from '../handwriting/HandwritingCanvas'
import type { Mode } from '../sample'

/** Router state passed by the writing page after a saved sample. */
export type ResultState = { sampleId: string; expectedClassId: number; mode: Mode; drawing: Drawing }

const routeFor: Record<Mode, string> = { exercise: '/write', collection: '/collect' }

type Prediction = { status: 'loading' } | PostPredictResult

type Decision =
  | { status: 'idle' }
  | { status: 'sending' }
  | { status: 'error' }
  | { status: 'taken' } // a different decision is already stored
  | { status: 'done'; markedCorrect: boolean }

const buttonClass = 'rounded-xl border border-slate-900 px-5 py-2.5 font-medium hover:bg-white/50 disabled:opacity-50'

function NoSample() {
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

function Result({ state }: { state: ResultState }) {
  const { sampleId, expectedClassId, mode, drawing } = state
  const [prediction, setPrediction] = useState<Prediction>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [decision, setDecision] = useState<Decision>({ status: 'idle' })
  const confirmation = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (decision.status === 'done' || decision.status === 'taken') confirmation.current?.focus()
  }, [decision.status])

  // Predicting is idempotent on the server, so a repeated effect (StrictMode) is harmless; `cancelled` drops stale answers.
  useEffect(() => {
    let cancelled = false
    postPredict(sampleId).then((result) => {
      if (!cancelled) setPrediction(result)
    })
    return () => {
      cancelled = true
    }
  }, [sampleId, attempt])

  const retry = () => {
    setPrediction({ status: 'loading' })
    setDecision({ status: 'idle' })
    setAttempt((n) => n + 1)
  }

  const expected = classById(expectedClassId)
  const nextLink = <ButtonLink to={routeFor[mode]}>Następny znak</ButtonLink>

  if ('status' in prediction) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold">Próbka zapisana</h1>
        <p role="status" aria-live="polite">
          Rozpoznawanie znaku…
        </p>
      </section>
    )
  }

  if (!prediction.ok) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold">Próbka zapisana</h1>
        <p role="alert">
          {prediction.kind === 'not_found' ? 'Nie znaleziono zapisanej próbki.' : 'Nie udało się rozpoznać znaku.'}
        </p>
        <div className="flex flex-wrap gap-3">
          {prediction.kind !== 'not_found' && (
            <button
              type="button"
              onClick={retry}
              className={buttonClass}
            >
              Spróbuj ponownie
            </button>
          )}
          {nextLink}
        </div>
      </section>
    )
  }

  const { inference } = prediction
  const predicted = classById(inference.predicted_class_id)
  const aiCorrect = inference.predicted_class_id === expectedClassId

  const decide = async (markedCorrect: boolean) => {
    setDecision({ status: 'sending' })
    const result = await postFeedback(sampleId, markedCorrect)
    if (result.ok) setDecision({ status: 'done', markedCorrect: result.feedback.user_final_marked_correct })
    else if (result.kind === 'conflict') setDecision({ status: 'taken' })
    else if (result.kind === 'no_prediction') retry()
    else setDecision({ status: 'error' })
  }
  const sending = decision.status === 'sending'
  const finished = decision.status === 'done' || decision.status === 'taken'

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Próbka zapisana</h1>
      {inference.model_version === 'mock' && (
        <p role="note" className="rounded-xl bg-amber-100 px-4 py-3 text-amber-900">
          To wersja testowa – wynik nie pochodzi jeszcze z prawdziwego modelu rozpoznawania pisma.
        </p>
      )}
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <figure className="space-y-2">
          <figcaption className="font-medium">Wzorzec</figcaption>
          <CharacterTemplate classId={expectedClassId} size={320} />
        </figure>
        <figure className="space-y-2">
          <figcaption className="font-medium">Twój zapis</figcaption>
          <StrokeReplay strokes={drawing.strokes} canvas={drawing.canvas} />
        </figure>
      </div>
      <p>
        Znak do napisania: <span className="font-kana text-2xl">{expected.character}</span> ({expected.romaji})
      </p>
      <p>
        Rozpoznany znak: <span className="font-kana text-2xl">{predicted.character}</span> ({predicted.romaji})
      </p>
      <p className={`text-lg font-bold ${aiCorrect ? 'text-green-700' : 'text-red-700'}`}>
        {aiCorrect ? '✓ Poprawnie' : '✗ Niepoprawnie'}
      </p>
      {!finished && (
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={sending} onClick={() => decide(aiCorrect)} className={buttonClass}>
            {sending ? 'Zapisywanie…' : 'Akceptuję wynik'}
          </button>
          <button type="button" disabled={sending} onClick={() => decide(!aiCorrect)} className={buttonClass}>
            {aiCorrect ? 'Zmieniam na niepoprawnie' : 'Zmieniam na poprawnie – napisałem dobrze'}
          </button>
        </div>
      )}
      {decision.status === 'error' && (
        <p role="alert">Nie udało się zapisać oceny – sprawdź połączenie i spróbuj ponownie.</p>
      )}
      {finished && (
        <div ref={confirmation} tabIndex={-1} className="space-y-4 outline-none">
          <p className="text-lg font-bold">
            {decision.status === 'taken'
              ? 'Ocena tej próbki została już zapisana.'
              : decision.markedCorrect
                ? 'Zaliczone'
                : 'Niezaliczone'}
          </p>
          {nextLink}
        </div>
      )}
    </section>
  )
}

export default function ResultPage() {
  const state = useLocation().state as ResultState | null
  return state ? <Result state={state} /> : <NoSample />
}
