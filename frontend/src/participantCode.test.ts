import { describe, expect, it } from 'vitest'
import { formatCode, normalizeCode } from './participantCode'

describe('formatCode', () => {
  it('shows the first 12 hex digits uppercase in groups of four', () => {
    expect(formatCode('3f6c1a52-9b0e-4c4b-9a43-2d8f0b7e1c11')).toBe('3F6C-1A52-9B0E')
  })
})

describe('normalizeCode', () => {
  it.each(['3F6C-1A52-9B0E', '3f6c1a529b0e', ' 3f6c 1a52 9b0e ', '3F6C-1a52-9b0E'])('accepts %j', (input) => {
    expect(normalizeCode(input)).toBe('3f6c1a529b0e')
  })

  it.each(['', '3F6C-1A52', '3F6C-1A52-9B0E-1', '3F6C-1A52-9B0G'])('rejects %j', (input) => {
    expect(normalizeCode(input)).toBeNull()
  })
})
