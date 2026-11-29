import { useEffect, useState } from 'react'
import { getHealth } from '../api'

type Status = 'checking' | 'ok' | 'down'

const LABELS: Record<Status, { text: string; className: string }> = {
  checking: { text: 'API: sprawdzanie…', className: 'text-slate-500' },
  ok: { text: 'API: połączono', className: 'text-green-700' },
  down: { text: 'API: niedostępne', className: 'text-red-700' },
}

export default function ApiStatus() {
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

  const { text, className } = LABELS[status]
  return (
    <p role="status" className={`text-sm ${className}`}>
      {text}
    </p>
  )
}
