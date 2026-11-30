import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { classes } from '../classes'
import { failureMessage, formatDate, kanaLabel, modeLabels, pointerLabels, statusLabels, yesNo } from './labels'
import { listSamples, FILTER_KEYS, type Filters, type ReviewItem } from './reviewApi'
import { useReviewContext } from './reviewContext'

const fieldClass = 'mt-1 block rounded-lg border border-slate-400 bg-white px-3 py-2'
const buttonClass = 'rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50 disabled:opacity-50'

type Loaded = { key: string; items: ReviewItem[]; total: number } | { key: string; error: string }

function Select({
  label,
  name,
  value,
  onChange,
  options,
}: {
  label: string
  name: string
  value: string
  onChange: (name: string, value: string) => void
  options: [value: string, text: string][]
}) {
  const id = `filter-${name}`
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(name, e.target.value)} className={fieldClass}>
        <option value="">Wszystkie</option>
        {options.map(([optionValue, text]) => (
          <option key={optionValue} value={optionValue}>
            {text}
          </option>
        ))}
      </select>
    </div>
  )
}

const filtersOf = (params: URLSearchParams) =>
  Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ''])) as Required<Filters>

const classOptions: [string, string][] = classes.map((c) => [String(c.id), `${c.character} (${c.romaji})`])

/** Filterable list of samples; the filters live in the query string, so a view can be linked. */
export default function ReviewList() {
  const { token, logout } = useReviewContext()
  const [params, setParams] = useSearchParams()
  const filters = filtersOf(params)
  const key = params.toString()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    let cancelled = false
    listSamples(token, filtersOf(new URLSearchParams(key))).then((result) => {
      if (cancelled) return
      if (result.ok) setLoaded({ key, ...result.data })
      else if (result.kind === 'unauthorized') logout(failureMessage(result))
      else setLoaded({ key, error: failureMessage(result) })
    })
    return () => {
      cancelled = true
    }
  }, [token, key, logout])

  const setFilter = (name: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    setParams(next)
  }

  const loadMore = async () => {
    if (!loaded || 'error' in loaded) return
    setLoadingMore(true)
    const result = await listSamples(token, filters, loaded.items.length)
    setLoadingMore(false)
    if (result.ok) setLoaded({ key, items: [...loaded.items, ...result.data.items], total: result.data.total })
    else if (result.kind === 'unauthorized') logout(failureMessage(result))
    else setLoaded({ key, error: failureMessage(result) })
  }

  const current = loaded?.key === key ? loaded : null

  return (
    <div className="space-y-4">
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Filtry" onSubmit={(e) => e.preventDefault()}>
        <Select label="Znak zadany" name="expected_class_id" value={filters.expected_class_id} onChange={setFilter} options={classOptions} />
        <Select label="Znak rozpoznany" name="predicted_class_id" value={filters.predicted_class_id} onChange={setFilter} options={classOptions} />
        <Select
          label="Zmiana oceny przez użytkownika"
          name="user_changed"
          value={filters.user_changed}
          onChange={setFilter}
          options={[
            ['true', 'tak'],
            ['false', 'nie'],
          ]}
        />
        <Select label="Urządzenie" name="pointer_type" value={filters.pointer_type} onChange={setFilter} options={Object.entries(pointerLabels)} />
        <Select label="Tryb" name="mode" value={filters.mode} onChange={setFilter} options={Object.entries(modeLabels)} />
        <Select label="Status" name="status" value={filters.status} onChange={setFilter} options={Object.entries(statusLabels)} />
      </form>

      {current && 'error' in current && <p role="alert">{current.error}</p>}
      {!current && <p>Wczytywanie…</p>}
      {current && 'items' in current && (
        <>
          <p>Liczba próbek: {current.total}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Próbki do weryfikacji, od najnowszych</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  {[
                    'Odebrano',
                    'Znak zadany',
                    'Znak rozpoznany',
                    'AI trafiło',
                    'Użytkownik uznał za poprawny',
                    'Urządzenie',
                    'Tryb',
                    'Status',
                    'Faktyczny znak',
                    'Do treningu',
                    'Recenzent',
                  ].map((title) => (
                    <th key={title} scope="col" className="px-2 py-2">
                      {title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {current.items.map((item) => (
                  <tr key={item.sample_id} className="border-b border-slate-200">
                    <th scope="row" className="px-2 py-2 font-normal">
                      <Link to={`/review/${item.sample_id}`} state={{ search: params.toString() }} className="underline">
                        {formatDate(item.received_at)}
                      </Link>
                    </th>
                    <td className="px-2 py-2">{kanaLabel(item.expected_class_id)}</td>
                    <td className="px-2 py-2">{item.predicted_class_id === null ? '–' : kanaLabel(item.predicted_class_id)}</td>
                    <td className="px-2 py-2">{yesNo(item.ai_marked_correct)}</td>
                    <td className="px-2 py-2">{yesNo(item.user_final_marked_correct)}</td>
                    <td className="px-2 py-2">{pointerLabels[item.pointer_type]}</td>
                    <td className="px-2 py-2">{modeLabels[item.mode]}</td>
                    <td className="px-2 py-2">{statusLabels[item.status]}</td>
                    <td className="px-2 py-2">{item.verified_class_id === null ? '–' : kanaLabel(item.verified_class_id)}</td>
                    <td className="px-2 py-2">{item.status === 'unreviewed' ? '–' : yesNo(item.usable_for_training)}</td>
                    <td className="px-2 py-2">{item.reviewer ?? '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {current.items.length === 0 && <p>Brak próbek dla wybranych filtrów.</p>}
          {current.items.length < current.total && (
            <button type="button" onClick={loadMore} disabled={loadingMore} className={buttonClass}>
              Więcej
            </button>
          )}
        </>
      )}
    </div>
  )
}
