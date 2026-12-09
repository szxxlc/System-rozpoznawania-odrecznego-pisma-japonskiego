import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { LanguageContext } from './context'
import { applyDocumentLanguage, detectLanguage, storeLanguage, type Lang } from './language'

/** Holds the current language; the detect/store logic lives in language.ts. Never touches writer or consent state. */
export default function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detectLanguage)

  useEffect(() => applyDocumentLanguage(lang), [lang])

  const setLang = useCallback((next: Lang) => {
    storeLanguage(next)
    setLangState(next)
  }, [])

  const value = useMemo(() => ({ lang, setLang }), [lang, setLang])
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}
