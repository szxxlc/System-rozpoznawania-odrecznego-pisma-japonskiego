import classSet from '@shared/classes.json'

export type KanaClass = {
  id: number
  character: string
  romaji: string
  script: 'hiragana' | 'katakana'
  unicode: string
  active: boolean
}

export const classSetVersion: string = classSet.class_set_version
export const classes: KanaClass[] = classSet.classes as KanaClass[]
export const activeClasses: KanaClass[] = classes.filter((c) => c.active)

export function classById(id: number): KanaClass {
  const found = classes.find((c) => c.id === id)
  if (!found) throw new Error(`Unknown class id: ${id}`)
  return found
}

// KanjiVG file name for a class: "U+3042" -> "03042.svg".
// Keep in sync with scripts/fetch-kanjivg.mjs (a test checks that the vendored files match).
export function strokeOrderFile(kanaClass: KanaClass): string {
  return `${kanaClass.unicode.slice(2).toLowerCase().padStart(5, '0')}.svg`
}

export function strokeOrderUrl(kanaClass: KanaClass): string {
  return `${import.meta.env.BASE_URL}kanjivg/${strokeOrderFile(kanaClass)}`
}
