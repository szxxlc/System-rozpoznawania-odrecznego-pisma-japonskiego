
import { join } from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { classes, strokeOrderFile } from './classes'

const dir = join(process.cwd(), 'public', 'kanjivg')

describe('vendored KanjiVG files', () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('.svg'))

  it('has exactly one file per class, named by the app helper', () => {
    expect(files).toHaveLength(92)
    expect(files.sort()).toEqual(classes.map(strokeOrderFile).sort())
  })

  it('keeps the original KanjiVG copyright notice', () => {
    for (const file of files) {
      expect(readFileSync(join(dir, file), 'utf8'), file).toContain('Copyright (C) 2009/2010/2011 Ulrich Apel.')
    }
  })
})
