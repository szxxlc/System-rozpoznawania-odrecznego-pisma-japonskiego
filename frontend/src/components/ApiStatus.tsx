import { useEffect, useState } from 'react'
import { getHealth } from '../api'
import { useT } from '../i18n/context'

type Status = 'checking' | 'ok' | 'down'

const CLASS_NAMES: Record<Status, string> = {
  checking: 'text-slate-500',
  ok: 'text-green-700',
  down: 'text-red-700',
}

export default function ApiStatus() {
  const { t } = useT()
  const [status, setStatus] = useState<Status>('checking')

  useEffect(() => {
    let cancelled = false
    getHealth().then((ok) => {
      if (!cancelled) setStatus(ok ? 'ok' : 'down')
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <p role="status" className={`text-sm ${CLASS_NAMES[status]}`}>
      {t.apiStatus[status]}
    </p>
  )
}
