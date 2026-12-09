import { useRef, useState } from 'react'
import StrokeOrder from '../components/StrokeOrder'
import StrokeReplay from '../handwriting/StrokeReplay'
import ClassPicker from './ClassPicker'
import { failureMessage, kanaLabel, modeLabels, pointerLabels } from './labels'
import QuickFilters from './QuickFilters'
import { decide, UNREVIEWED_DECISION, type QueueFilters, type ReviewDecision, type ReviewItem } from './reviewApi'
import { useReviewContext } from './reviewContext'
import { SPEEDS, useReplaySpeed } from './replaySpeed'
import { buttonClass } from './styles'
import { useQuickQueue } from './useQuickQueue'
import { SHORTCUT_HELP, useQuickShortcuts } from './useQuickShortcuts'
import { useSampleDetail } from './useSampleDetail'

const REJECT_REASONS = ['kolejność/kierunek', 'nieczytelny', 'inne']
const bigButton = `${buttonClass} min-h-12 min-w-28 px-6`

function SampleInfo({ item }: { item: ReviewItem }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      <dt className="font-medium">Znak zadany</dt>
      <dd className="font-kana text-2xl">{kanaLabel(item.expected_class_id)}</dd>
      <dt className="font-medium">Znak rozpoznany</dt>
      <dd>{item.predicted_class_id === null ? 'brak predykcji' : kanaLabel(item.predicted_class_id)}</dd>
      <dt className="font-medium">Urządzenie</dt>
      <dd>{pointerLabels[item.pointer_type]}</dd>
      <dt className="font-medium">Tryb</dt>
      <dd>{modeLabels[item.mode]}</dd>
    </dl>
  )
}

/** Quick review: unreviewed samples one by one, grouped by character; one decision moves on to the next. */
export default function ReviewQuick() {
  const { token, logout } = useReviewContext()
  const [filters, setFilters] = useState<QueueFilters>({})
  const queue = useQuickQueue(token, filters, logout)
  const { current, position, lastDecided } = queue
  const { detail, error: detailError } = useSampleDetail(token, current?.sample_id ?? null, logout)
  const [speed, setSpeed] = useReplaySpeed()
  const [replayKey, setReplayKey] = useState(0)
  const [picking, setPicking] = useState(false)
  const [reason, setReason] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false) // guards against a second decision before the first one is saved
  const [actionError, setActionError] = useState<string | null>(null)

  // Saves the decision; `then` runs only when the server accepted it, otherwise the sample stays.
  const send = async (sampleId: string, decision: ReviewDecision, then: () => void) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setActionError(null)
    const result = await decide(token, sampleId, decision)
    busyRef.current = false
    setBusy(false)
    if (result.ok) then()
    else if (result.kind === 'unauthorized') logout(failureMessage(result))
    else setActionError(failureMessage(result))
  }

  const advance = () => {
    queue.commit()
    setReason(null)
  }
  const verify = (classId: number) => {
    setPicking(false)
    if (current) send(current.sample_id, { status: 'verified', verified_class_id: classId, usable_for_training: true, notes: null }, advance)
  }
  const actions = {
    ok: () => current && verify(current.expected_class_id),
    reject: () =>
      current && send(current.sample_id, { status: 'rejected', verified_class_id: null, usable_for_training: false, notes: reason }, advance),
    other: () => current && setPicking(true),
    undo: () => lastDecided && send(lastDecided.sample_id, UNREVIEWED_DECISION, () => queue.restore()),
    replay: () => setReplayKey((k) => k + 1),
    setSpeed,
  }
  useQuickShortcuts(actions, !picking)

  return (
    <div className="space-y-4">
      <QuickFilters onApply={setFilters} />
      {queue.error && <p role="alert">{queue.error}</p>}
      {actionError && <p role="alert">{actionError}</p>}
      {queue.loading && <p>Wczytywanie…</p>}
      {!queue.loading && !current && !queue.error && <p>Brak niezweryfikowanych próbek do oceny.</p>}

      {current && position && (
        <>
          <p className="font-medium">
            {`${position.inGroup} z ${position.groupSize} w tej grupie / ${position.total} łącznie`}
          </p>
          <div className="flex flex-wrap gap-8">
            <div>
              {detail ? (
                <StrokeReplay key={current.sample_id} strokes={detail.strokes} canvas={detail.canvas} autoPlay replayKey={replayKey} speed={speed} annotated />
              ) : (
                <p>{detailError ?? 'Wczytywanie zapisu…'}</p>
              )}
              <div role="group" aria-label="Tempo odtwarzania" className="mt-3 flex gap-2">
                {SPEEDS.map((s) => (
                  <button key={s} type="button" aria-pressed={s === speed} onClick={() => setSpeed(s)} className={`${buttonClass} min-h-12 min-w-12 aria-pressed:bg-slate-900 aria-pressed:text-white`}>
                    {s}×
                  </button>
                ))}
              </div>
            </div>
            <StrokeOrder classId={current.expected_class_id} size={320} />
            <SampleInfo item={current} />
          </div>
        </>
      )}

      {picking && <ClassPicker onPick={verify} onCancel={() => setPicking(false)} />}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={!current || busy} onClick={actions.ok} className={bigButton}>
          OK
        </button>
        <button type="button" disabled={!current || busy} onClick={actions.reject} className={bigButton}>
          Odrzuć
        </button>
        <button type="button" disabled={!current || busy} onClick={actions.other} className={bigButton}>
          Inny znak
        </button>
        <button type="button" disabled={!queue.canUndo || busy} onClick={actions.undo} className={bigButton}>
          Cofnij
        </button>
        <div role="group" aria-label="Powód odrzucenia" className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Powód odrzucenia:</span>
          {REJECT_REASONS.map((text) => (
            <button
              key={text}
              type="button"
              aria-pressed={reason === text}
              onClick={() => setReason(reason === text ? null : text)}
              className="min-h-12 rounded-full border border-slate-400 px-4 text-sm aria-pressed:bg-slate-900 aria-pressed:text-white"
            >
              {text}
            </button>
          ))}
        </div>
      </div>
      <p className="text-sm">Ocenione w tej sesji: {queue.decidedCount}</p>

      <section aria-label="Skróty klawiszowe">
        <h2 className="font-bold">Skróty klawiszowe</h2>
        <ul className="text-sm">
          {SHORTCUT_HELP.map(([keys, action]) => (
            <li key={keys}>
              <kbd className="rounded border border-slate-400 bg-white px-1">{keys}</kbd> – {action}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
