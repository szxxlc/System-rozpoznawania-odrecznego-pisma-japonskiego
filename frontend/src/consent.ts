import zgodaEn from '@docs/zgoda.en.md?raw'
import zgodaPl from '@docs/zgoda.md?raw'
import type { Lang } from './i18n/language'

// The consent texts live in docs/zgoda.md (PL) and docs/zgoda.en.md (EN); both use the same structure
// (headings, checkbox line, last "[ button ]" line). Editing a file and bumping `consent_version` in both is all
// it takes to publish a new consent: users re-accept it. The two versions must stay equal (checked at import).

export type ConsentText = {
  /** Markdown shown to the participant (without the checkbox line). */
  participantText: string
  checkboxLabel: string
  /** Label of the last button line, e.g. "[ Start ]" gives "Start". */
  startLabel: string
}

function match(raw: string, file: string, pattern: RegExp, what: string): RegExpMatchArray {
  const found = raw.match(pattern)
  if (!found) throw new Error(`${file}: missing ${what}`)
  return found
}

function parse(raw: string, file: string) {
  const version = match(raw, file, /`consent_version`:\s*\*\*([^*\s]+)\*\*/, 'consent_version')[1]
  const body = match(raw, file, /^## Tekst dla uczestnika\s*$([\s\S]*?)^> ☐ (.+)$/m, 'participant text and checkbox line')
  const start = match(raw, file, /^\[\s*(.+?)\s*\]\s*$(?![\s\S]*^\[\s*.+?\s*\]\s*$)/m, 'start button line')[1]
  const text: ConsentText = { participantText: body[1].trim(), checkboxLabel: body[2].trim(), startLabel: start }
  return { version, text }
}

const parsed = { pl: parse(zgodaPl, 'docs/zgoda.md'), en: parse(zgodaEn, 'docs/zgoda.en.md') }

if (parsed.pl.version !== parsed.en.version) {
  throw new Error(`consent_version differs: zgoda.md has ${parsed.pl.version}, zgoda.en.md has ${parsed.en.version}`)
}

/** The version shared by both language files. */
export const consentVersion: string = parsed.pl.version

export const consentFor = (lang: Lang): ConsentText => parsed[lang].text
