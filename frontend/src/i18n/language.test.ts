import { afterEach, describe, expect, it, vi } from 'vitest'
import { LANG_KEY, applyDocumentLanguage, detectLanguage, languageFromNavigator, storeLanguage } from './language'

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('languageFromNavigator', () => {
  it.each([
    ['pl-PL', 'pl'],
    ['pl', 'pl'],
    ['en-US', 'en'],
    ['de', 'en'],
    ['', 'en'],
    [undefined, 'en'],
  ])('maps %s to %s', (input, expected) => {
    expect(languageFromNavigator(input)).toBe(expected)
  })
})

describe('detectLanguage', () => {
  it('uses the browser language without a stored choice', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
    expect(detectLanguage()).toBe('en')
  })

  it('prefers the stored choice over the browser language', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('pl-PL')
    localStorage.setItem(LANG_KEY, 'en')
    expect(detectLanguage()).toBe('en')
  })

  it('ignores an invalid stored value', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('pl-PL')
    localStorage.setItem(LANG_KEY, 'xx')
    expect(detectLanguage()).toBe('pl')
  })

  it('falls back to the browser language when storage is unavailable', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('pl-PL')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(detectLanguage()).toBe('pl')
  })
})

describe('storeLanguage', () => {
  it('persists the choice', () => {
    storeLanguage('en')
    expect(localStorage.getItem(LANG_KEY)).toBe('en')
  })

  it('does not throw when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => storeLanguage('en')).not.toThrow()
  })
})

describe('applyDocumentLanguage', () => {
  it('sets the lang attribute of <html>', () => {
    applyDocumentLanguage('en')
    expect(document.documentElement.lang).toBe('en')
  })
})
