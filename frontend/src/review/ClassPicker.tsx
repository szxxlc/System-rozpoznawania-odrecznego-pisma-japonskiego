import { useEffect, useRef, useState } from 'react'
import { filterClasses } from '../classes'
import { buttonClass, fieldClass } from './styles'

/** Search over the 92 classes by romaji or by the character itself; picking one calls `onPick`. */
export default function ClassPicker({ onPick, onCancel }: { onPick: (classId: number) => void; onCancel: () => void }) {
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const matches = filterClasses(query)

  useEffect(() => input.current?.focus(), [])

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') onCancel()
    else if (event.key === 'Enter' && event.target === input.current && matches.length > 0) onPick(matches[0].id)
  }

  return (
    <div role="dialog" aria-label="Wybór znaku" onKeyDown={onKeyDown} className="space-y-3 rounded-2xl border border-slate-400 bg-white p-4 shadow">
      <div>
        <label htmlFor="class-search" className="block font-medium">
          Znak (romaji lub sam znak)
        </label>
        <input
          id="class-search"
          ref={input}
          type="search"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={`${fieldClass} w-full max-w-xs`}
        />
      </div>
      {matches.length === 0 && <p>Brak pasujących znaków.</p>}
      <ul className="flex max-h-64 flex-wrap gap-2 overflow-y-auto">
        {matches.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onPick(c.id)} className="min-h-12 min-w-16 rounded-xl border border-slate-400 px-3 py-1 hover:bg-slate-100">
              <span className="font-kana text-2xl">{c.character}</span> <span className="text-sm">{c.romaji}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onCancel} className={buttonClass}>
        Anuluj
      </button>
    </div>
  )
}
