import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { en } from './en'
import { pl } from './pl'

// Runtime twin of the compile-time `Dict` check: lists every path with the kind of value (function arity included).
function shape(value: unknown, path = ''): string[] {
  if (typeof value === 'function') return [`${path}()/${value.length}`]
  if (typeof value === 'string') return [path]
  return Object.entries(value as object).flatMap(([key, child]) => shape(child, path ? `${path}.${key}` : key))
}

describe('dictionaries', () => {
  it('pl and en have the same keys, message kinds and argument counts', () => {
    expect(shape(en)).toEqual(shape(pl))
  })

  it('has no empty strings', () => {
    const empty = (dict: unknown): string[] =>
      Object.entries(dict as object).flatMap(([key, v]) =>
        typeof v === 'string' ? (v === '' ? [key] : []) : typeof v === 'object' ? empty(v).map((k) => `${key}.${k}`) : [],
      )
    expect([...empty(pl), ...empty(en)]).toEqual([])
  })
})

describe('participant-facing source files', () => {
  const src = join(process.cwd(), 'src')
  const files = (target: string): string[] =>
    statSync(target).isDirectory()
      ? readdirSync(target).flatMap((name) => files(join(target, name)))
      : /\.tsx?$/.test(target) && !/\.test\.tsx?$/.test(target)
        ? [target]
        : []
  // The review panel (src/review) stays Polish and the dictionaries (src/i18n) are the one place for Polish text.
  const checked = [...['pages', 'components', 'handwriting'].flatMap((dir) => files(join(src, dir))), join(src, 'useSampleSubmission.ts')]

  it('finds the files to check', () => {
    expect(checked.length).toBeGreaterThan(10)
  })

  it('contain no Polish diacritics outside the dictionaries', () => {
    const offenders = checked.filter((file) => /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(readFileSync(file, 'utf8')))
    expect(offenders.map((file) => file.slice(src.length))).toEqual([])
  })
})
