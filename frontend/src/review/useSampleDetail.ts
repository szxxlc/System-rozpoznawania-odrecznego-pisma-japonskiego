import { useEffect, useState } from 'react'
import { failureMessage } from './labels'
import { getSample, type ReviewDetail } from './reviewApi'

type Loaded = { id: string; detail: ReviewDetail } | { id: string; error: string }

/** Full record (the strokes) of one sample; nothing while another sample's record is still loading. */
export function useSampleDetail(token: string, sampleId: string | null, logout: (message?: string) => void) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    if (!sampleId) return
    let cancelled = false
    getSample(token, sampleId).then((result) => {
      if (cancelled) return
      if (result.ok) setLoaded({ id: sampleId, detail: result.data })
      else if (result.kind === 'unauthorized') logout(failureMessage(result))
      else setLoaded({ id: sampleId, error: failureMessage(result) })
    })
    return () => {
      cancelled = true
    }
  }, [token, sampleId, logout])

  const current = loaded?.id === sampleId ? loaded : null
  return {
    detail: current && 'detail' in current ? current.detail : null,
    error: current && 'error' in current ? current.error : null,
  }
}
