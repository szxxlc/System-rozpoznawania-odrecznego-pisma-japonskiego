import { LANGS } from '../i18n/language'
import { useT } from '../i18n/context'

export default function LanguageSwitcher() {
  const { t, lang, setLang } = useT()
  return (
    <div role="group" aria-label={t.layout.languageSwitcherAria} className="flex overflow-hidden rounded-lg ring-1 ring-black/20">
      {LANGS.map((code) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={lang === code}
          onClick={() => setLang(code)}
          className={`px-2.5 py-1 text-sm font-medium text-slate-900 hover:bg-white/50 ${lang === code ? 'bg-white/70' : ''}`}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  )
}
