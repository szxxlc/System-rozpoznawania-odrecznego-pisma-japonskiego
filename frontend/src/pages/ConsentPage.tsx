import { useState, type FormEvent } from 'react'
import Markdown from 'react-markdown'
import { useLocation, useNavigate } from 'react-router'
import { postConsent, postConsentWithdrawal, postWriterLookup, type LookupResult } from '../api'
import ButtonLink from '../components/ButtonLink'
import { consentFor, consentVersion } from '../consent'
import { useLang } from '../i18n/context'
import { formatCode, normalizeCode } from '../participantCode'
import {
  acceptConsent,
  isPersistent,
  setConsentRecorded,
  useWriter,
  withdrawConsent,
  type Handedness,
  type JapaneseLevel,
} from '../writer'

const handednessOptions: [Handedness | '', string][] = [
  ['right', 'Prawą'],
  ['left', 'Lewą'],
  ['other', 'Inną'],
  ['', 'Wolę nie podawać'],
]

const levelOptions: [JapaneseLevel | '', string][] = [
  ['none', 'Wcale'],
  ['beginner', 'Podstawowo'],
  ['intermediate', 'Średnio'],
  ['advanced', 'Zaawansowanie'],
  ['native', 'Ojczysty'],
  ['', 'Wolę nie podawać'],
]

function RadioGroup<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string
  name: string
  options: [T | '', string][]
  value: T | ''
  onChange: (v: T | '') => void
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {options.map(([v, label]) => (
          <label key={label} className="flex items-center gap-1.5">
            <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

// Only the writing routes are valid targets after consent (no open redirect via router state).
// The query string of the requested page (e.g. ?powtorzenia=2) is kept, a hash is dropped.
const writingRoutes = ['/write', '/collect']
const defaultTarget = '/collect'
function useTarget() {
  const from = (useLocation().state as { from?: unknown } | null)?.from
  const [, pathname, search = ''] = typeof from === 'string' ? (from.match(/^([^?#]*)(\?[^#]*)?/) ?? []) : []
  return writingRoutes.includes(pathname) ? pathname + search : defaultTarget
}

// Router state `notice` explains why the writer landed here again (set when the server refused a withdrawn id).
const withdrawnNotice = 'Zgoda dla tego identyfikatora została wycofana – udziel jej ponownie.'
const withdrawalError = 'Nie udało się zapisać wycofania zgody – sprawdź połączenie i spróbuj ponownie.'

const lookupErrors: Record<Exclude<LookupResult, { ok: true }>['kind'], string> = {
  not_found: 'Nie znaleziono kodu, sprawdź go.',
  ambiguous: 'Ten kod pasuje do więcej niż jednej osoby – napisz do nas, a wskażemy właściwy.',
  invalid: 'Kod ma 12 znaków (cyfry 0-9 i litery A-F), np. 3F6C-1A52-9B0E.',
  network: 'Nie udało się sprawdzić kodu – sprawdź połączenie i spróbuj ponownie.',
  server: 'Nie udało się sprawdzić kodu – spróbuj ponownie za chwilę.',
}

/** "I already wrote before": checks a participant code and reports the found writer_id. */
function CodeLookup({ foundId, onFound }: { foundId: string | null; onFound: (writerId: string) => void }) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  async function check() {
    const normalized = normalizeCode(code)
    if (!normalized) return setError(lookupErrors.invalid)
    setChecking(true)
    setError(null)
    const result = await postWriterLookup(normalized)
    setChecking(false)
    if (result.ok) onFound(result.writerId)
    else setError(lookupErrors[result.kind])
  }

  if (foundId) {
    return (
      <p role="status" className="rounded-xl bg-momo-green/30 p-3">
        Znaleziono kod {formatCode(foundId)}. Zaakceptuj zgodę poniżej, żeby pisać dalej jako ta sama osoba.
      </p>
    )
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="font-medium underline">
        Pisałeś(-aś) już wcześniej? Wpisz swój kod uczestnika
      </button>
    )
  }
  return (
    <div className="space-y-2">
      <label htmlFor="participant-code" className="block font-medium">
        Kod uczestnika
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="participant-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void check()
            }
          }}
          placeholder="XXXX-XXXX-XXXX"
          autoComplete="off"
          aria-describedby="participant-code-error"
          className="rounded-xl border border-slate-900 bg-white px-3 py-2 font-mono"
        />
        <button
          type="button"
          onClick={check}
          disabled={checking}
          className="rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50 disabled:opacity-50"
        >
          Sprawdź kod
        </button>
      </div>
      <p id="participant-code-error" role="alert" className="font-medium text-red-700">
        {error}
      </p>
    </div>
  )
}

function ConsentForm() {
  const target = useTarget()
  // writer_id found by participant code; accepting the consent continues as that writer.
  const [foundId, setFoundId] = useState<string | null>(null)
  const navigate = useNavigate()
  const [agreed, setAgreed] = useState(false)
  const [handedness, setHandedness] = useState<Handedness | ''>('')
  const [level, setLevel] = useState<JapaneseLevel | ''>('')

  const [saving, setSaving] = useState(false)
  const { lang } = useLang()
  const { participantText, checkboxLabel, startLabel } = consentFor(lang)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    const writer = acceptConsent({ handedness: handedness || null, japanese_level: level || null }, lang, foundId ?? undefined)
    const result = await postConsent(writer)
    if (result.ok) setConsentRecorded(true)
    // Any other failure is retried by the writing page before the first sample is sent.
    if (!result.ok && result.kind === 'conflict') {
      // The server knows this id as withdrawn: forget it, so the next acceptance gets a new one.
      withdrawConsent()
      navigate('/', { replace: true, state: { from: target, notice: 'withdrawn' } })
      return
    }
    navigate(target)
  }

  return (
    <>
      <CodeLookup foundId={foundId} onFound={setFoundId} />
      <form onSubmit={submit} className="space-y-6">
      <div className="space-y-2 text-slate-800 [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6">
        <Markdown>{participantText}</Markdown>
      </div>
      <label className="flex items-start gap-2 rounded-xl bg-white p-4 ring-1 ring-black/10">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-1.5"
        />
        <span>{checkboxLabel}</span>
      </label>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold">Pytania opcjonalne</legend>
        <RadioGroup legend="Którą ręką piszesz?" name="handedness" options={handednessOptions} value={handedness} onChange={setHandedness} />
        <RadioGroup legend="Jak dobrze znasz japoński?" name="japanese_level" options={levelOptions} value={level} onChange={setLevel} />
      </fieldset>
      <button
        type="submit"
        disabled={!agreed || saving}
        className="rounded-xl bg-slate-900 px-5 py-2.5 font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {startLabel}
      </button>
    </form>
    </>
  )
}

function ConsentGiven({ writerId, acceptedAt }: { writerId: string; acceptedAt: string }) {
  const target = useTarget()
  const [confirming, setConfirming] = useState(false)
  const [failed, setFailed] = useState(false)

  // Local consent stays until the server confirms the withdrawal, so the proof never lags behind the app.
  async function withdraw() {
    setFailed(false)
    const result = await postConsentWithdrawal(writerId)
    if (result.ok) withdrawConsent()
    else setFailed(true)
  }
  return (
    <div className="space-y-4">
      <p>Zgoda udzielona {new Date(acceptedAt).toLocaleDateString('pl-PL')} (wersja {consentVersion}).</p>
      <p>
        Kod uczestnika widzisz na dole strony. Podaj go w wiadomości, jeśli chcesz skorzystać ze swoich praw (np.
        usunięcia próbek).
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <ButtonLink to={target}>Dalej</ButtonLink>
        {confirming ? (
          <>
            <span role="alert">Na pewno wycofać zgodę?</span>
            <button
              type="button"
              onClick={withdraw}
              className="rounded-xl bg-momo-pink px-4 py-2 font-medium text-slate-900 hover:opacity-80"
            >
              Tak, wycofaj
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50">
              Anuluj
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50">
            Wycofaj zgodę
          </button>
        )}
      </div>
      {failed && (
        <p role="alert" className="font-medium text-red-700">
          {withdrawalError}
        </p>
      )}
    </div>
  )
}

export default function ConsentPage() {
  const writer = useWriter()
  const valid = writer?.consent_version === consentVersion
  const notice = (useLocation().state as { notice?: unknown } | null)?.notice
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Zgoda na udział w zbieraniu danych</h1>
      {!isPersistent() && (
        <p role="status" className="rounded-xl bg-momo-pink/30 p-3">
          Twoja przeglądarka nie pozwala zapamiętać zgody – po zamknięciu karty trzeba będzie zaakceptować ją
          ponownie.
        </p>
      )}
      {notice === 'withdrawn' && !valid && (
        <p role="status" className="rounded-xl bg-momo-pink/30 p-3">
          {withdrawnNotice}
        </p>
      )}
      {valid && writer ? <ConsentGiven writerId={writer.writer_id} acceptedAt={writer.accepted_at} /> : <ConsentForm />}
    </section>
  )
}
