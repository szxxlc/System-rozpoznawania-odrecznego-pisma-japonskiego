import { describe, expect, it } from 'vitest'
import classSet from '@shared/classes.json'
import { activeClasses, classes, classSetVersion, filterClasses } from './classes'

describe('class set', () => {
  it('contains 92 classes with ids 0..91', () => {
    expect(classes).toHaveLength(92)
    expect(classes.map((c) => c.id)).toEqual(Array.from({ length: 92 }, (_, i) => i))
  })

  it('activeClasses matches the active flags', () => {
    expect(activeClasses).toEqual(classSet.classes.filter((c) => c.active))
    expect(activeClasses.every((c) => c.active)).toBe(true)
  })

  it('exposes the version from the shared file', () => {
    expect(classSetVersion).toBe(classSet.class_set_version)
  })

  it('filters by romaji or by the character itself', () => {
    expect(filterClasses('')).toHaveLength(92)
    expect(filterClasses(' KA ').map((c) => c.character)).toContain('か')
    expect(filterClasses('お').map((c) => c.romaji)).toEqual(['o'])
    expect(filterClasses('qqq')).toEqual([])
  })
})
