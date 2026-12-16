import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { postFeedback, postPredict, type Inference, type PostPredictResult } from '../api'
import ButtonLink from '../components/ButtonLink'
import CharacterTemplate from '../components/CharacterTemplate'
import { classById } from '../classes'
import { useT } from '../i18n/context'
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

/** What every model recognized: the main model (possibly the fusion of both) first, then `other_models`. */
type ModelResult = { modelVersion: string; classId: number }

function modelResults(inference: Inference): ModelResult[] {
  return [inference, ...(inference.other_models ?? [])].map((m) => ({
    modelVersion: m.model_version,
    classId: m.predicted_class_id,
  }))
}

const buttonClass = 'rounded-xl border border-slate-900 px-5 py-2.5 font-medium hover:bg-white/50 disabled:opacity-50'

function NoSample() {
  const { t } = useT()
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{t.result.title}</h1>
      <p>{t.result.noSample}</p>
      <div className="flex gap-3">
        <ButtonLink to="/write">{t.layout.navWrite}</ButtonLink>
        <ButtonLink to="/collect">{t.layout.navCollect}</ButtonLink>
      </div>
    </section>
  )
}

function ModelResults({ results, expectedClassId }: { results: ModelResult[]; expectedClassId: number }) {
  const { t } = useT()
  const name = (version: string) =>
    version.startsWith('fusion')
      ? t.result.modelFusion
      : version.startsWith('offline_cnn')
        ? t.result.modelOffline
        : version.startsWith('online_bilstm')
          ? t.result.modelOnline
          : version
  // The agreement line is about the single networks; a fusion of them is listed but not counted.
  const networks = results.filter((r) => !r.modelVersion.startsWith('fusion'))
  const correct = networks.filter((r) => r.classId === expectedClassId)
  const agreement =
    correct.length === networks.length
      ? t.result.allModelsCorrect
      : correct.length === 0
        ? t.result.noModelCorrect
        : t.result.onlyModelsCorrect(correct.map((r) => name(r.modelVersion)).join(', '))
  return (
    <div className="space-y-1">
      <p>{t.result.recognized}</p>
      <ul className="space-y-1">
        {results.map((r) => {
          const c = classById(r.classId)
          const ok = r.classId === expectedClassId
          return (
            <li key={r.modelVersion}>
              {name(r.modelVersion)}: <span className="font-kana text-2xl">{c.character}</span> ({c.romaji}){' '}
              <span className={ok ? 'text-green-700' : 'text-red-700'}>{ok ? '✓' : '✗'}</span>
            </li>
          )
        })}
      </ul>
      <p className="text-sm">{agreement}</p>
    </div>
  )
}

function Result({ state }: { state: ResultState }) {
  const { t } = useT()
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
  const nextLink = <ButtonLink to={routeFor[mode]}>{t.result.nextCharacter}</ButtonLink>

  if ('status' in prediction) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold">{t.result.savedTitle}</h1>
        <p role="status" aria-live="polite">
          {t.result.recognizing}
        </p>
      </section>
    )
  }

  if (!prediction.ok) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold">{t.result.savedTitle}</h1>
        <p role="alert">
          {prediction.kind === 'not_found' ? t.result.notFound : t.result.recognitionFailed}
        </p>
        <div className="flex flex-wrap gap-3">
          {prediction.kind !== 'not_found' && (
            <button
              type="button"
              onClick={retry}
              className={buttonClass}
            >
              {t.result.retry}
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
      <h1 className="text-2xl font-bold">{t.result.savedTitle}</h1>
      {inference.model_version === 'mock' && (
        <p role="note" className="rounded-xl bg-amber-100 px-4 py-3 text-amber-900">
          {t.result.mockModel}
        </p>
      )}
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <figure className="space-y-2">
          <figcaption className="font-medium">{t.result.template}</figcaption>
          <CharacterTemplate classId={expectedClassId} size={320} />
        </figure>
        <figure className="space-y-2">
          <figcaption className="font-medium">{t.result.yourWriting}</figcaption>
          <StrokeReplay strokes={drawing.strokes} canvas={drawing.canvas} />
        </figure>
      </div>
      <p>
        {t.result.expected} <span className="font-kana text-2xl">{expected.character}</span> ({expected.romaji})
      </p>
      {inference.other_models?.length ? (
        <ModelResults results={modelResults(inference)} expectedClassId={expectedClassId} />
      ) : (
        <p>
          {t.result.recognized} <span className="font-kana text-2xl">{predicted.character}</span> ({predicted.romaji})
        </p>
      )}
      <p className={`text-lg font-bold ${aiCorrect ? 'text-green-700' : 'text-red-700'}`}>
        {aiCorrect ? t.result.correct : t.result.incorrect}
      </p>
      {!finished && (
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={sending} onClick={() => decide(aiCorrect)} className={buttonClass}>
            {sending ? t.result.saving : t.result.accept}
          </button>
          <button type="button" disabled={sending} onClick={() => decide(!aiCorrect)} className={buttonClass}>
            {aiCorrect ? t.result.changeToIncorrect : t.result.changeToCorrect}
          </button>
        </div>
      )}
      {decision.status === 'error' && (
        <p role="alert">{t.result.feedbackError}</p>
      )}
      {finished && (
        <div ref={confirmation} tabIndex={-1} className="space-y-4 outline-none">
          <p className="text-lg font-bold">
            {decision.status === 'taken'
              ? t.result.feedbackTaken
              : decision.markedCorrect
                ? t.result.passed
                : t.result.failed}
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
