import { useState } from 'react'
import { useT } from '../i18n/context'
import { formatCode } from '../participantCode'
import { useWriter } from '../writer'

/** The writer's participant code with a copy button; renders nothing before a writer exists. */
export default function ParticipantCode() {
  const { t } = useT()
  const writer = useWriter()
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  if (!writer) return null
  const code = formatCode(writer.writer_id)

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied('yes')
    } catch {
      // No clipboard access (insecure context, permissions): the code stays selectable on screen.
      setCopied('failed')
    }
  }

  return (
    <div className="mb-3 space-y-1 text-sm text-slate-800">
      <p>
        {t.participantCode.label} <code className="font-mono font-semibold select-all">{code}</code>{' '}
        <button type="button" onClick={copy} className="rounded-lg border border-slate-900 px-2 py-0.5 hover:bg-white/50">
          {t.participantCode.copy}
        </button>
        <span role="status" className="ml-2">
          {copied === 'yes' && t.participantCode.copied}
          {copied === 'failed' && t.participantCode.copyFailed}
        </span>
      </p>
      <p>{t.participantCode.saveHint}</p>
    </div>
  )
}
