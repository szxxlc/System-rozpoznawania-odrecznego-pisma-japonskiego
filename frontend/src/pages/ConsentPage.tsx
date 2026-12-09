import { useState, type FormEvent } from 'react'
import Markdown from 'react-markdown'
import { useLocation, useNavigate } from 'react-router'
import { postConsent, postConsentWithdrawal, postWriterLookup } from '../api'
import ButtonLink from '../components/ButtonLink'
import { consentFor, consentVersion } from '../consent'
import { useT } from '../i18n/context'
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

const handednessKeys: Handedness[] = ['right', 'left', 'other']
const levelKeys: JapaneseLevel[] = ['none', 'beginner', 'intermediate', 'advanced', 'native']

/** Option list for a RadioGroup: the labelled keys plus the shared "prefer not to say" (empty value). */
const optionsFor = <T extends string>(keys: T[], labels: Record<T, string>, preferNotToSay: string): [T | '', string][] => [
  ...keys.map((k): [T, string] => [k, labels[k]]),
  ['', preferNotToSay],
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

/** "I already wrote before": checks a participant code and reports the found writer_id. */
function CodeLookup({ foundId, onFound }: { foundId: string | null; onFound: (writerId: string) => void }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState<keyof typeof t.consent.lookup.errors | null>(null)
  const [checking, setChecking] = useState(false)

  async function check() {
    const normalized = normalizeCode(code)
    if (!normalized) return setError('invalid')
    setChecking(true)
    setError(null)
    const result = await postWriterLookup(normalized)
    setChecking(false)
    if (result.ok) onFound(result.writerId)
    else setError(result.kind)
  }

  if (foundId) {
    return (
      <p role="status" className="rounded-xl bg-momo-green/30 p-3">
        {t.consent.lookup.found(formatCode(foundId))}
      </p>
    )
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="font-medium underline">
        {t.consent.lookup.open}
      </button>
    )
  }
  return (
    <div className="space-y-2">
      <label htmlFor="participant-code" className="block font-medium">
        {t.consent.lookup.label}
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
          {t.consent.lookup.check}
        </button>
      </div>
      <p id="participant-code-error" role="alert" className="font-medium text-red-700">
        {error && t.consent.lookup.errors[error]}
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
  const { t, lang } = useT()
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
        <legend className="text-lg font-semibold">{t.consent.optionalQuestions}</legend>
        <RadioGroup
          legend={t.consent.handednessLegend}
          name="handedness"
          options={optionsFor(handednessKeys, t.consent.handedness, t.consent.preferNotToSay)}
          value={handedness}
          onChange={setHandedness}
        />
        <RadioGroup
          legend={t.consent.levelLegend}
          name="japanese_level"
          options={optionsFor(levelKeys, t.consent.level, t.consent.preferNotToSay)}
          value={level}
          onChange={setLevel}
        />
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
  const { t } = useT()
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
      <p>{t.consent.givenOn(new Date(acceptedAt).toLocaleDateString(t.common.locale), consentVersion)}</p>
      <p>{t.consent.codeInFooter}</p>
      <div className="flex flex-wrap items-center gap-3">
        <ButtonLink to={target}>{t.consent.next}</ButtonLink>
        {confirming ? (
          <>
            <span role="alert">{t.consent.confirmWithdraw}</span>
            <button
              type="button"
              onClick={withdraw}
              className="rounded-xl bg-momo-pink px-4 py-2 font-medium text-slate-900 hover:opacity-80"
            >
              {t.consent.yesWithdraw}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50">
              {t.consent.cancel}
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50">
            {t.consent.withdraw}
          </button>
        )}
      </div>
      {failed && (
        <p role="alert" className="font-medium text-red-700">
          {t.consent.withdrawalError}
        </p>
      )}
    </div>
  )
}

export default function ConsentPage() {
  const { t } = useT()
  const writer = useWriter()
  const valid = writer?.consent_version === consentVersion
  const notice = (useLocation().state as { notice?: unknown } | null)?.notice
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{t.consent.title}</h1>
      {!isPersistent() && (
        <p role="status" className="rounded-xl bg-momo-pink/30 p-3">
          {t.consent.notPersistent}
        </p>
      )}
      {notice === 'withdrawn' && !valid && (
        <p role="status" className="rounded-xl bg-momo-pink/30 p-3">
          {t.consent.withdrawnNotice}
        </p>
      )}
      {valid && writer ? <ConsentGiven writerId={writer.writer_id} acceptedAt={writer.accepted_at} /> : <ConsentForm />}
    </section>
  )
}
