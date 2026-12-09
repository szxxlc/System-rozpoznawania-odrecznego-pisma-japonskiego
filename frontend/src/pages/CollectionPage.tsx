import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { postWriterProgress } from '../api'
import CharacterTemplate from '../components/CharacterTemplate'
import StrokeOrder from '../components/StrokeOrder'
import { activeClasses, classById } from '../classes'
import { parseRepetitions, planSeries, REPETITION_OPTIONS } from '../collection/plan'
import { useT } from '../i18n/context'
import { clearProgress, loadProgress, saveProgress, type Progress } from '../collection/progress'
import HandwritingCanvas, { type Drawing } from '../handwriting/HandwritingCanvas'
import { buildSample } from '../sample'
import { getSessionId } from '../session'
import { useSampleSubmission } from '../useSampleSubmission'
import { generateUuid, getWriter } from '../writer'

const buttonClass = 'rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50 disabled:opacity-50'
const primaryButtonClass =
  'rounded-xl bg-slate-900 px-5 py-2.5 font-medium text-white hover:bg-slate-700 disabled:opacity-50'

type Summary = { saved: number; skipped: number }

/**
 * Active classes the writer has already written on any device (null until known or when the request failed).
 * `refresh` reloads them and returns the result, so a new series always plans from fresh data.
 */
function useWrittenClasses(startScreenShown: boolean) {
  const [written, setWritten] = useState<Set<number> | null>(null)
  const refresh = useCallback(async () => {
    const next = await loadWrittenClasses()
    setWritten(next)
    return next
  }, [])
  // Reloaded whenever the start screen is shown again (mount, after pausing, after a finished series).
  useEffect(() => {
    if (startScreenShown) void loadWrittenClasses().then(setWritten)
  }, [startScreenShown])
  return { written, refresh }
}

async function loadWrittenClasses(): Promise<Set<number> | null> {
  const writerId = getWriter()?.writer_id
  const ids = writerId ? await postWriterProgress(writerId) : null
  return ids && new Set(ids.filter((id) => activeClasses.some((c) => c.id === id)))
}

/** Collection series: every character once per round, in random order, with progress kept between visits. */
export default function CollectionPage() {
  const { t } = useT()
  const [searchParams] = useSearchParams()
  const [repetitions, setRepetitions] = useState(() => parseRepetitions(searchParams.get('powtorzenia')))
  // The series being written or paused; null when there is none. Persisted after every step.
  const [progress, setProgress] = useState<Progress | null>(loadProgress)
  const [running, setRunning] = useState(false)
  const [summary, setSummary] = useState<Summary | null>(null)
  // The writer's preference (default: visible); a character records whether the diagram was visible at any time.
  const [showStrokes, setShowStrokes] = useState(true)
  const { written, refresh } = useWrittenClasses(!running && !summary)

  const start = async () => {
    // A failed progress request only means the plain plan (no blocking).
    const writtenNow = await refresh()
    const next: Progress = {
      version: 1,
      plan: planSeries(activeClasses.map((c) => c.id), repetitions, Math.random, writtenNow ?? undefined),
      index: 0,
      repetitions,
      savedCount: 0,
      skippedCount: 0,
      startedAt: new Date().toISOString(),
    }
    saveProgress(next)
    setProgress(next)
    setRunning(true)
  }

  const restart = () => {
    clearProgress()
    setProgress(null)
  }

  const advance = (saved: boolean) => {
    if (!progress) return
    const next: Progress = {
      ...progress,
      index: progress.index + 1,
      savedCount: progress.savedCount + (saved ? 1 : 0),
      skippedCount: progress.skippedCount + (saved ? 0 : 1),
    }
    if (next.index >= next.plan.length) {
      clearProgress()
      setProgress(null)
      setRunning(false)
      setSummary({ saved: next.savedCount, skipped: next.skippedCount })
      return
    }
    saveProgress(next)
    setProgress(next)
  }

  if (summary) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold">{t.collection.summaryTitle}</h1>
        <p>
          {t.collection.summary(summary.saved, summary.skipped)}
        </p>
        <button type="button" onClick={() => setSummary(null)} className={primaryButtonClass}>
          {t.collection.newSeries}
        </button>
      </section>
    )
  }

  if (progress && running) {
    return (
      <Series
        key={progress.index}
        progress={progress}
        showStrokes={showStrokes}
        onToggleStrokes={() => setShowStrokes((v) => !v)}
        onAdvance={advance}
        onPause={() => setRunning(false)}
      />
    )
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{t.collection.title}</h1>
      <p>{t.collection.intro}</p>
      {written && (
        <p>{t.collection.alreadyHave(written.size, activeClasses.length)}</p>
      )}
      {progress ? (
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => setRunning(true)} className={primaryButtonClass}>
            {t.collection.continueSeries(progress.index, progress.plan.length)}
          </button>
          <button type="button" onClick={restart} className={buttonClass}>
            {t.collection.restart}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <label className="block">
            <span className="mr-2 font-medium">{t.collection.repetitions}</span>
            <select
              value={repetitions}
              onChange={(e) => setRepetitions(Number(e.target.value))}
              className="rounded-xl border border-slate-900 bg-white px-3 py-2"
            >
              {REPETITION_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div>
            <button type="button" onClick={start} className={primaryButtonClass}>
              {t.collection.start}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

type SeriesProps = {
  progress: Progress
  showStrokes: boolean
  onToggleStrokes: () => void
  onAdvance: (saved: boolean) => void
  onPause: () => void
}

/** One character of the series; remounted (keyed by the position) so every sample starts clean. */
function Series({ progress, showStrokes, onToggleStrokes, onAdvance, onPause }: SeriesProps) {
  const { t } = useT()
  const kanaClass = classById(progress.plan[progress.index])
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const { sending, error, submit, discardBody } = useSampleSubmission()
  // Whether the diagram was visible at any moment of this character (the series remounts per character, so it resets).
  const [strokeOrderSeen, setStrokeOrderSeen] = useState(showStrokes)

  const handleToggleStrokes = () => {
    if (!showStrokes) setStrokeOrderSeen(true)
    onToggleStrokes()
  }

  const handleChange = (next: Drawing) => {
    discardBody()
    setDrawing(next)
  }

  const handleSubmit = async () => {
    if (!drawing) return
    const sampleId = await submit((writer) =>
      buildSample({
        drawing,
        kanaClass,
        mode: 'collection',
        strokeOrderShown: strokeOrderSeen,
        writer,
        sessionId: getSessionId(),
        sampleId: generateUuid(),
        createdAt: new Date().toISOString(),
      }),
    )
    if (sampleId !== null) onAdvance(true)
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{t.collection.copyTitle}</h1>
      <div>
        <progress
          value={progress.index}
          max={progress.plan.length}
          aria-label={t.collection.progressAria}
          className="momo-progress"
        />
        <p className="text-sm text-slate-700">
          {t.collection.position(progress.index + 1, progress.plan.length)}
        </p>
      </div>
      <p>
        <span className="sr-only">{t.common.writeCharacter}</span>
        <span className="text-5xl font-bold">{kanaClass.romaji}</span>{' '}
        <span className="text-slate-700">({kanaClass.script})</span>
      </p>
      <div className="flex flex-col items-center gap-6 md:flex-row md:items-start">
        <CharacterTemplate classId={kanaClass.id} />
        <div className="w-full">
          <HandwritingCanvas onChange={handleChange} />
        </div>
      </div>
      <button type="button" aria-pressed={showStrokes} onClick={handleToggleStrokes} className={buttonClass}>
        {showStrokes ? t.collection.hideStrokes : t.collection.showStrokes}
      </button>
      {showStrokes && (
        <div>
          <StrokeOrder classId={kanaClass.id} />
        </div>
      )}
      {error && (
        <p role="alert" className="font-medium text-red-700">
          {t.errors[error]}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!drawing || drawing.strokes.length === 0 || sending}
          className={primaryButtonClass}
        >
          {sending ? t.common.sending : t.common.send}
        </button>
        <button type="button" onClick={() => onAdvance(false)} disabled={sending} className={buttonClass}>
          {t.common.skip}
        </button>
        <button type="button" onClick={onPause} disabled={sending} className={buttonClass}>
          {t.collection.pause}
        </button>
      </div>
    </section>
  )
}
