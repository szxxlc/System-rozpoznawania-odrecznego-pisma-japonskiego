import { useMemo, type ReactNode } from 'react'
import { LanguageContext } from './context'
import type { Lang } from './language'

/** Pins the language of a subtree (the Polish-only review panel) so shared components follow it, not the switcher. */
export default function FixedLanguage({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo(() => ({ lang, setLang: () => {} }), [lang])
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}
