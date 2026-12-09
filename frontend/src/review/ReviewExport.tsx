import { useCallback, useEffect, useState } from 'react'
import {
  downloadExport,
  listExports,
  previewExport,
  type ExportEvent,
  type ExportPreview,
  type ExportRequest,
  type ExportStatus,
  type ReviewItem,
  type ReviewResult,
} from './reviewApi'
import { exportStatusLabels, failureMessage, filtersSummary, formatDate, modeLabels, pointerLabels } from './labels'
import { useReviewContext } from './reviewContext'

const fieldClass = 'mt-1 block rounded-lg border border-slate-400 bg-white px-3 py-2'
const buttonClass = 'rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50 disabled:opacity-50'

type Form = {
  statuses: ExportStatus[]
  pointers: ReviewItem['pointer_type'][]
  modes: ReviewItem['mode'][]
  since: string
  until: string
  writers: string
}

const emptyForm: Form = { statuses: [], pointers: [], modes: [], since: '', until: '', writers: '' }

/** Form to request body: empty fields are omitted (the server then applies no filter / its default). */
function toRequest(form: Form): ExportRequest {
  const writers = form.writers.split(/[\s,]+/).filter(Boolean)
  return {
    ...(form.statuses.length && { statuses: form.statuses }),
    ...(form.pointers.length && { pointers: form.pointers }),
    ...(form.modes.length && { modes: form.modes }),
    ...(form.since && { since: form.since }),
    ...(form.until && { until: form.until }),
    ...(writers.length && { writers }),
  }
}

const EMPTY_RESULT_DETAIL = 'no samples match the filters'

function Checkboxes<V extends string>({
  legend,
  options,
  selected,
  onChange,
}: {
  legend: string
  options: [V, string][]
  selected: V[]
  onChange: (selected: V[]) => void
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {options.map(([value, text]) => (
          <label key={value} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={selected.includes(value)}
              onChange={(e) => onChange(e.target.checked ? [...selected, value] : selected.filter((v) => v !== value))}
            />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Dataset export: choose filters, check the summary, download the ZIP; below, the history of exports. */
export default function ReviewExport() {
  const { token, logout } = useReviewContext()
  const [form, setForm] = useState(emptyForm)
  const [preview, setPreview] = useState<{ key: string; data: ExportPreview } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<ExportEvent[] | null>(null)

  const request = toRequest(form)
  const key = JSON.stringify(request)

  /** Common handling of a failed call: log out on 401, otherwise show the message. */
  const fail = useCallback(
    (failure: Extract<ReviewResult<unknown>, { ok: false }>) => {
      if (failure.kind === 'unauthorized') logout(failureMessage(failure))
      else if (failure.kind === 'invalid' && failure.detail?.join() === EMPTY_RESULT_DETAIL) {
        setError('Brak próbek spełniających wybrane filtry.')
      } else setError(failureMessage(failure))
    },
    [logout],
  )

  const loadHistory = useCallback(
    () =>
      listExports(token).then((result) => {
        if (result.ok) setHistory(result.data)
        else fail(result)
      }),
    [token, fail],
  )

  useEffect(() => {
    void loadHistory()
  }, [loadHistory])

  const update = (changes: Partial<Form>) => {
    setForm({ ...form, ...changes })
    setError(null)
  }

  const showPreview = async () => {
    setBusy(true)
    setError(null)
    setPreview(null)
    const result = await previewExport(token, request)
    setBusy(false)
    if (result.ok) setPreview({ key, data: result.data })
    else fail(result)
  }

  const download = async () => {
    setBusy(true)
    setError(null)
    const result = await downloadExport(token, request)
    setBusy(false)
    if (!result.ok) return fail(result)
    const url = URL.createObjectURL(result.data.blob)
    const link = document.createElement('a')
    link.href = url
    link.download = result.data.filename
    link.click()
    URL.revokeObjectURL(url)
    void loadHistory()
  }

  const current = preview?.key === key ? preview.data : null

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold">Eksport danych</h2>
      <form className="space-y-4" aria-label="Filtry eksportu" onSubmit={(e) => e.preventDefault()}>
        <div>
          <Checkboxes
            legend="Status"
            options={Object.entries(exportStatusLabels) as [ExportStatus, string][]}
            selected={form.statuses}
            onChange={(statuses) => update({ statuses })}
          />
          <p className="mt-1 text-sm">Bez zaznaczenia – domyślnie: tylko zweryfikowane i przydatne do treningu.</p>
        </div>
        <div className="flex flex-wrap gap-4">
          <div>
            <label htmlFor="export-since" className="block text-sm font-medium">
              Od
            </label>
            <input id="export-since" type="date" value={form.since} onChange={(e) => update({ since: e.target.value })} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="export-until" className="block text-sm font-medium">
              Do
            </label>
            <input id="export-until" type="date" value={form.until} onChange={(e) => update({ until: e.target.value })} className={fieldClass} />
          </div>
        </div>
        <Checkboxes
          legend="Urządzenie"
          options={Object.entries(pointerLabels) as [ReviewItem['pointer_type'], string][]}
          selected={form.pointers}
          onChange={(pointers) => update({ pointers })}
        />
        <Checkboxes
          legend="Tryb"
          options={Object.entries(modeLabels) as [ReviewItem['mode'], string][]}
          selected={form.modes}
          onChange={(modes) => update({ modes })}
        />
        <div>
          <label htmlFor="export-writers" className="block text-sm font-medium">
            Kody uczestników
          </label>
          <textarea
            id="export-writers"
            rows={3}
            value={form.writers}
            onChange={(e) => update({ writers: e.target.value })}
            className={`${fieldClass} w-full max-w-md`}
          />
          <p className="mt-1 text-sm">Oddziel spacją, przecinkiem lub nową linią. Puste pole – wszyscy uczestnicy.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={showPreview} disabled={busy} className={buttonClass}>
            Podsumowanie
          </button>
          <button type="button" onClick={download} disabled={busy || !current} className={buttonClass}>
            Pobierz ZIP
          </button>
        </div>
        <p className="text-sm">
          Dane uczestników – przechowuj wyłącznie na zaszyfrowanym dysku, zgodnie ze zgodą uczestników.
        </p>
      </form>

      {error && <p role="alert">{error}</p>}
      {current && (
        <section aria-label="Podsumowanie eksportu" className="space-y-2">
          <p>
            Próbki: {current.samples}, uczestnicy: {current.writers}, klasy: {current.classes}
          </p>
          {!current.training_ready && (
            <p>Ten zestaw nie jest gotowy do treningu (wybrano statusy inne niż domyślne).</p>
          )}
          {current.warnings.length > 0 && (
            <ul className="list-disc pl-5">
              {current.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-lg font-bold">Historia eksportów</h3>
        {history?.length === 0 && <p>Brak eksportów.</p>}
        {history && history.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Historia eksportów, od najnowszych</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  {['Recenzent', 'Data', 'Filtry', 'Liczba próbek', 'Wersja zbioru', 'SHA-256'].map((title) => (
                    <th key={title} scope="col" className="px-2 py-2">
                      {title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((event) => (
                  <tr key={event.id} className="border-b border-slate-200">
                    <td className="px-2 py-2">{event.reviewer}</td>
                    <td className="px-2 py-2">{formatDate(event.created_at)}</td>
                    <td className="px-2 py-2">{filtersSummary(event.filters)}</td>
                    <td className="px-2 py-2">{event.samples}</td>
                    <td className="px-2 py-2">{event.dataset_version}</td>
                    <td className="px-2 py-2" title={event.sha256}>
                      {event.sha256.slice(0, 12)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
