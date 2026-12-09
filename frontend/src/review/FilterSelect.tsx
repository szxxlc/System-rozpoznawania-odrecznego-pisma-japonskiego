import { fieldClass } from './styles'

/** Labelled <select> with an "all" option, shared by the list and the quick review filters. */
export default function FilterSelect({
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
