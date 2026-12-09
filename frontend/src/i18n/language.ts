export const LANGS = ['pl', 'en'] as const
export type Lang = (typeof LANGS)[number]

export const LANG_KEY = 'momo.lang.v1'

export const isLang = (value: unknown): value is Lang => LANGS.includes(value as Lang)

/** Polish browsers get Polish, everything else (or no preference) gets English. */
export function languageFromNavigator(navigatorLanguage: string | undefined): Lang {
  return navigatorLanguage?.toLowerCase().startsWith('pl') ? 'pl' : 'en'
}

export function readStoredLanguage(): Lang | null {
  try {
    const stored = localStorage.getItem(LANG_KEY)
    return isLang(stored) ? stored : null
  } catch {
    return null
  }
}

/** Stored choice first, then the browser language. */
export function detectLanguage(): Lang {
  return readStoredLanguage() ?? languageFromNavigator(typeof navigator === 'undefined' ? undefined : navigator.language)
}

/** Remembers the choice; when storage is blocked it just lasts until the page is closed. */
export function storeLanguage(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang)
  } catch {
    // storage unavailable: the choice stays in memory only
  }
}

export function applyDocumentLanguage(lang: Lang): void {
  document.documentElement.lang = lang
}
