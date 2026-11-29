import zgodaRaw from '@docs/zgoda.md?raw'
import { describe, expect, it } from 'vitest'
import { checkboxLabel, consentVersion, participantText, startLabel } from './consent'

describe('consent text parsed from docs/zgoda.md', () => {
  it('extracts version, text and labels', () => {
    expect(consentVersion).toBe(/`consent_version`:\s*\*\*(\d+)\*\*/.exec(zgodaRaw)?.[1])
    expect(participantText).toContain('Na czym polega udział')
    expect(participantText).toContain('Twoje prawa')
    expect(participantText).not.toContain('☐')
    expect(participantText).not.toContain('## Tekst dla uczestnika')
    expect(checkboxLabel).toMatch(/^Mam ukończone 18 lat/)
    expect(startLabel).toBe('Rozpoczynam')
  })
})
