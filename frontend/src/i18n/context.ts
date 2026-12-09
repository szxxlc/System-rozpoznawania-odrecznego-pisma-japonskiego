import { createContext, useContext } from 'react'
import { en } from './en'
import type { Lang } from './language'
import { pl, type Dict } from './pl'
import { plural, type PluralForms } from './plural'

export const dictionaries: Record<Lang, Dict> = { pl, en }

export type LanguageState = { lang: Lang; setLang: (lang: Lang) => void }

export const LanguageContext = createContext<LanguageState | null>(null)

export function useLang(): LanguageState {
  const state = useContext(LanguageContext)
  if (!state) throw new Error('useLang must be used inside <LanguageProvider>')
  return state
}

/** The dictionary of the current language, plus the language itself and a plural helper bound to it. */
export function useT() {
  const { lang, setLang } = useLang()
  return {
    t: dictionaries[lang],
    lang,
    setLang,
    plural: (n: number, forms: PluralForms[Lang]) => plural(lang, n, forms as never),
  }
}
