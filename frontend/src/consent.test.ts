import zgodaEn from '@docs/zgoda.en.md?raw'
import zgodaPl from '@docs/zgoda.md?raw'
import { describe, expect, it } from 'vitest'
import { consentFor, consentVersion } from './consent'

const versionIn = (raw: string) => /`consent_version`:\s*\*\*(\d+)\*\*/.exec(raw)?.[1]

describe('consent texts parsed from docs/zgoda.md and docs/zgoda.en.md', () => {
  it('keeps the same consent_version in both files (guard: change both together)', () => {
    expect(versionIn(zgodaPl)).toBeDefined()
    expect(versionIn(zgodaEn)).toBe(versionIn(zgodaPl))
    expect(consentVersion).toBe(versionIn(zgodaPl))
  })

  it('extracts the Polish text and labels', () => {
    const { participantText, checkboxLabel, startLabel } = consentFor('pl')
    expect(participantText).toContain('Na czym polega udział')
    expect(participantText).toContain('Twoje prawa')
    expect(participantText).not.toContain('☐')
    expect(participantText).not.toContain('## Tekst dla uczestnika')
    expect(checkboxLabel).toMatch(/^Mam ukończone 18 lat/)
    expect(startLabel).toBe('Rozpoczynam')
  })

  it('extracts the English text and labels', () => {
    const { participantText, checkboxLabel, startLabel } = consentFor('en')
    expect(participantText.length).toBeGreaterThan(200)
    expect(participantText).not.toContain('☐')
    expect(participantText).not.toContain('Na czym polega udział')
    expect(checkboxLabel).toMatch(/^I am at least 18 years old/)
    expect(startLabel).toBe('Start')
  })
})
