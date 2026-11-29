import zgoda from '@docs/zgoda.md?raw'

// The consent text lives in docs/zgoda.md (single source). Editing that file and bumping
// `consent_version` in it is all it takes to publish a new consent: users re-accept it.

function match(pattern: RegExp, what: string): RegExpMatchArray {
  const found = zgoda.match(pattern)
  if (!found) throw new Error(`docs/zgoda.md: missing ${what}`)
  return found
}

export const consentVersion: string = match(/`consent_version`:\s*\*\*([^*\s]+)\*\*/, 'consent_version')[1]

const body = match(/^## Tekst dla uczestnika\s*$([\s\S]*?)^> ☐ (.+)$/m, 'participant text and checkbox line')

/** Markdown shown to the participant (without the checkbox line). */
export const participantText: string = body[1].trim()

export const checkboxLabel: string = body[2].trim()

/** Label of the last button line, e.g. "[ Rozpoczynam ]". */
export const startLabel: string = match(/^\[\s*(.+?)\s*\]\s*$(?![\s\S]*^\[\s*.+?\s*\]\s*$)/m, 'start button line')[1]
