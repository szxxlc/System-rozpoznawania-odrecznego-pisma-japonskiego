import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import CharacterTemplate from '../components/CharacterTemplate'
import { classes } from '../classes'
import { failureMessage, formatDate, kanaLabel, modeLabels, pointerLabels, statusLabels, yesNo } from './labels'
import { decide, getSample, type ReviewDecision, type ReviewDetail as Detail } from './reviewApi'
import { useReviewContext } from './reviewContext'
import StrokeReplay from '../handwriting/StrokeReplay'

const buttonClass = 'rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50 disabled:opacity-50'

type Loaded = { key: string; detail: Detail } | { key: string; error: string }

function Summary({ detail }: { detail: Detail }) {
  const { task, inference, feedback } = detail
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      <dt className="font-medium">Znak zadany</dt>
      <dd className="flex items-center gap-2">
        <CharacterTemplate classId={task.expected_class_id} size={56} />
        {kanaLabel(task.expected_class_id)}
      </dd>
      <dt className="font-medium">Znak rozpoznany</dt>
      <dd>
        {inference ? (
          <>
            {kanaLabel(inference.predicted_class_id)}
            {typeof inference.score === 'number' && ` – wynik ${inference.score.toFixed(2)}`}
            {inference.top_k && inference.top_k.length > 0 && (
              <span className="block text-sm">
                Najlepsze: {inference.top_k.map((t) => `${kanaLabel(t.class_id)} ${t.score.toFixed(2)}`).join(', ')}
              </span>
            )}
            <span className="block text-sm">Model: {inference.model_version}</span>
            {inference.other_models?.map((m) => (
              <span key={m.model_version} className="block text-sm">
                Inny model: {kanaLabel(m.predicted_class_id)}
                {typeof m.score === 'number' && ` – wynik ${m.score.toFixed(2)}`} ({m.model_version})
              </span>
            ))}
          </>
        ) : (
          'brak predykcji'
        )}
      </dd>
      <dt className="font-medium">AI trafiło zadany znak</dt>
      <dd>{yesNo(feedback?.ai_marked_correct ?? null)}</dd>
      <dt className="font-medium">Użytkownik uznał za poprawny</dt>
      <dd>{yesNo(feedback?.user_final_marked_correct ?? null)}</dd>
      <dt className="font-medium">Urządzenie</dt>
      <dd>{pointerLabels[detail.device.pointer_type]}</dd>
      <dt className="font-medium">Tryb</dt>
      <dd>{modeLabels[task.mode]}</dd>
      <dt className="font-medium">Napisano</dt>
      <dd>{formatDate(detail.created_at)}</dd>
      <dt className="font-medium">Odebrano</dt>
      <dd>{formatDate(detail.received_at)}</dd>
    </dl>
  )
}

function ReviewForm({ detail, onSubmit }: { detail: Detail; onSubmit: (d: ReviewDecision) => Promise<string[] | null> }) {
  const { review } = detail
  const [classId, setClassId] = useState(String(review?.verified_class_id ?? detail.task.expected_class_id))
  const [usable, setUsable] = useState(review?.status === 'verified' ? review.usable_for_training : true)
  const [notes, setNotes] = useState(review?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[] | null>(null)

  const submit = async (status: ReviewDecision['status']) => {
    setBusy(true)
    setErrors(null)
    const verified = status === 'verified'
    const failure = await onSubmit({
      status,
      verified_class_id: verified ? Number(classId) : null,
      usable_for_training: verified && usable,
      notes: notes.trim() || null,
    })
    setBusy(false)
    setErrors(failure)
  }

  return (
    <form className="space-y-3" aria-label="Decyzja recenzenta" onSubmit={(e) => e.preventDefault()}>
      <div>
        <label htmlFor="verified-class" className="block font-medium">
          Faktycznie napisany znak
        </label>
        <select
          id="verified-class"
          value={classId}
          onChange={(e) => setClassId(e.target.value)}
          className="mt-1 block rounded-lg border border-slate-400 bg-white px-3 py-2"
        >
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.character} ({c.romaji})
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={usable} onChange={(e) => setUsable(e.target.checked)} />
        Przydatna do treningu
      </label>
      <div>
        <label htmlFor="review-notes" className="block font-medium">
          Notatki
        </label>
        <textarea
          id="review-notes"
          value={notes}
          maxLength={1000}
          onChange={(e) => setNotes(e.target.value)}
          className="mt-1 block w-full max-w-lg rounded-lg border border-slate-400 bg-white px-3 py-2"
        />
      </div>
      {errors && (
        <ul role="alert" className="list-disc pl-5">
          {errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => submit('verified')} className={buttonClass}>
          Zweryfikuj
        </button>
        <button type="button" disabled={busy} onClick={() => submit('rejected')} className={buttonClass}>
          Odrzuć
        </button>
        <button type="button" disabled={busy} onClick={() => submit('unreviewed')} className={buttonClass}>
          Cofnij do niezweryfikowanej
        </button>
      </div>
    </form>
  )
}

function History({ detail }: { detail: Detail }) {
  if (detail.history.length === 0) return <p>Brak decyzji.</p>
  return (
    <ol className="list-decimal space-y-1 pl-5">
      {detail.history.map((entry, i) => (
        <li key={i}>
          {formatDate(entry.created_at)} – {entry.reviewer}: {statusLabels[entry.review.status]}
          {entry.review.verified_class_id !== null && ` jako ${kanaLabel(entry.review.verified_class_id)}`}
          {entry.review.status === 'verified' && (entry.review.usable_for_training ? ', do treningu' : ', nie do treningu')}
          {entry.review.notes && ` (${entry.review.notes})`}
        </li>
      ))}
    </ol>
  )
}

/** One sample: replay of the strokes, context, the review form and the decision history. */
export default function ReviewDetail() {
  const { token, logout } = useReviewContext()
  const { sampleId = '' } = useParams()
  const location = useLocation()
  const [version, setVersion] = useState(0)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const key = `${sampleId}:${version}`
  const back = `/review${location.state?.search ? `?${location.state.search}` : ''}`

  useEffect(() => {
    let cancelled = false
    getSample(token, sampleId).then((result) => {
      if (cancelled) return
      if (result.ok) setLoaded({ key, detail: result.data })
      else if (result.kind === 'unauthorized') logout(failureMessage(result))
      else setLoaded({ key, error: failureMessage(result) })
    })
    return () => {
      cancelled = true
    }
  }, [token, sampleId, key, logout])

  // Resolves to the server's messages when the decision is refused, null when it was saved.
  const submitDecision = async (decision: ReviewDecision): Promise<string[] | null> => {
    const result = await decide(token, sampleId, decision)
    if (result.ok) {
      setVersion((v) => v + 1)
      return null
    }
    if (result.kind === 'unauthorized') logout(failureMessage(result))
    return [failureMessage(result)]
  }

  const current = loaded?.key === key ? loaded : null
  // A reload after a decision keeps showing the previous data instead of flashing "loading".
  const shown = current ?? (loaded?.key.startsWith(`${sampleId}:`) ? loaded : null)

  return (
    <div className="space-y-6">
      <Link to={back} className="inline-block underline">
        ← Wróć do listy
      </Link>
      {!shown && <p>Wczytywanie…</p>}
      {shown && 'error' in shown && <p role="alert">{shown.error}</p>}
      {shown && 'detail' in shown && (
        <>
          <div className="flex flex-wrap gap-8">
            <StrokeReplay key={shown.detail.sample_id} strokes={shown.detail.strokes} canvas={shown.detail.canvas} />
            <Summary detail={shown.detail} />
          </div>
          <section className="space-y-3">
            <h2 className="text-xl font-bold">Recenzja</h2>
            <p>
              Aktualny status: {statusLabels[shown.detail.review?.status ?? 'unreviewed']}
              {shown.detail.review?.reviewer && ` (${shown.detail.review.reviewer})`}
            </p>
            <ReviewForm key={shown.detail.history.length} detail={shown.detail} onSubmit={submitDecision} />
          </section>
          <section className="space-y-3">
            <h2 className="text-xl font-bold">Historia decyzji</h2>
            <History detail={shown.detail} />
          </section>
        </>
      )}
    </div>
  )
}
