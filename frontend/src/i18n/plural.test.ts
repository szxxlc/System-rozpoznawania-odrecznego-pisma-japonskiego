import { describe, expect, it } from 'vitest'
import { plural } from './plural'

const pl = { one: 'znak', few: 'znaki', many: 'znaków' }
const en = { one: 'character', other: 'characters' }

describe('plural', () => {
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
  ])('uses the Polish form for %i', (n, expected) => {
    expect(plural('pl', n, pl)).toBe(expected)
  })

  it.each([
    [0, 'characters'],
    [1, 'character'],
    [2, 'characters'],
    [21, 'characters'],
  ])('uses the English form for %i', (n, expected) => {
    expect(plural('en', n, en)).toBe(expected)
  })
})
