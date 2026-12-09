import { useState } from 'react'
import FilterSelect from './FilterSelect'
import { modeLabels, pointerLabels } from './labels'
import type { QueueFilters } from './reviewApi'
import { buttonClass, fieldClass } from './styles'

/** Mode, device and participant code(s) of the quick review queue; applied together with the button. */
export default function QuickFilters({ onApply }: { onApply: (filters: QueueFilters) => void }) {
  const [draft, setDraft] = useState<Required<QueueFilters>>({ mode: '', pointer_type: '', writer: '' })
  const set = (name: string, value: string) => setDraft((d) => ({ ...d, [name]: value }))

  return (
    <form
      aria-label="Filtry kolejki"
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        onApply({ ...draft, writer: draft.writer.trim() })
      }}
    >
      <FilterSelect label="Tryb" name="mode" value={draft.mode} onChange={set} options={Object.entries(modeLabels)} />
      <FilterSelect label="Urządzenie" name="pointer_type" value={draft.pointer_type} onChange={set} options={Object.entries(pointerLabels)} />
      <div>
        <label htmlFor="filter-writer" className="block text-sm font-medium">
          Kod uczestnika (kilka po przecinku)
        </label>
        <input id="filter-writer" value={draft.writer} onChange={(e) => set('writer', e.target.value)} className={fieldClass} />
      </div>
      <button type="submit" className={buttonClass}>
        Zastosuj filtry
      </button>
    </form>
  )
}
