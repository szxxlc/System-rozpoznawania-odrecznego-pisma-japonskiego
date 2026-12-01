import { describe, expect, it } from 'vitest'
import { pluralPl } from './plural'

const forms = ['znak', 'znaki', 'znaków'] as const

describe('pluralPl', () => {
  it.each([
    [0, 'znaków'],
    [1, 'znak'],
    [2, 'znaki'],
    [4, 'znaki'],
    [5, 'znaków'],
    [12, 'znaków'],
    [22, 'znaki'],
    [25, 'znaków'],
    [112, 'znaków'],
  ])('uses the right form for %i', (n, expected) => {
    expect(pluralPl(n, forms)).toBe(expected)
  })
})
