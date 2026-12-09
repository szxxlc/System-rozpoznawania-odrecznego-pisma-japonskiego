import { useCallback, useEffect, useRef, useState } from 'react'
import { failureMessage } from './labels'
import { listQueue, listQueueGroups, type QueueFilters, type QueueGroup, type ReviewItem } from './reviewApi'

// Fetch the next page when the loaded part of the queue runs low.
const LOW_WATER = 5

type State = {
  key: string
  /** Undecided samples in review order; the first one is the current sample. */
  queue: ReviewItem[]
  /** Unreviewed samples left on the server (the loaded `queue` is a prefix of them). */
  remaining: number
  groups: QueueGroup[]
  /** Samples decided in this session, the last one first (the undo stack). */
  decided: ReviewItem[]
}

export type QuickQueue = {
  loading: boolean
  error: string | null
  current: ReviewItem | null
  /** 1-based position of the current sample in its class group, the group size and the whole queue size. */
  position: { inGroup: number; groupSize: number; total: number } | null
  decidedCount: number
  canUndo: boolean
  /** The current sample was decided: move on to the next one. */
  commit: () => void
  /** The last decided sample was put back as unreviewed: it becomes the current one again. */
  restore: () => ReviewItem | null
  lastDecided: ReviewItem | null
}

/** Queue of unreviewed samples ordered by class, with the counters and the undo stack of one session. */
export function useQuickQueue(token: string, filters: QueueFilters, logout: (message?: string) => void): QuickQueue {
  const key = JSON.stringify(filters)
  const [state, setState] = useState<State | null>(null)
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null)
  const fetching = useRef<string | null>(null) // the filters of the page being fetched

  const fail = useCallback(
    (result: Parameters<typeof failureMessage>[0], forKey: string) => {
      if (result.kind === 'unauthorized') logout(failureMessage(result))
      else setFailure({ key: forKey, message: failureMessage(result) })
    },
    [logout],
  )

  useEffect(() => {
    let cancelled = false
    const active: QueueFilters = JSON.parse(key)
    Promise.all([listQueue(token, active), listQueueGroups(token, active)]).then(([page, groups]) => {
      if (cancelled) return
      if (!page.ok) fail(page, key)
      else if (!groups.ok) fail(groups, key)
      else setState({ key, queue: page.data.items, remaining: page.data.total, groups: groups.data.groups, decided: [] })
    })
    return () => {
      cancelled = true
    }
  }, [token, key, fail])

  const loaded = state?.key === key ? state : null

  // Decided samples leave the server's list, so the loaded queue always is its prefix: continue after it.
  useEffect(() => {
    if (!loaded || fetching.current === key) return
    if (loaded.queue.length >= LOW_WATER || loaded.queue.length >= loaded.remaining) return
    fetching.current = key
    const active: QueueFilters = JSON.parse(key)
    listQueue(token, active, loaded.queue.length).then((page) => {
      fetching.current = null
      if (!page.ok) return fail(page, key)
      setState((s) => {
        if (!s || s.key !== key) return s
        const known = new Set(s.queue.map((item) => item.sample_id))
        const fresh = page.data.items.filter((item) => !known.has(item.sample_id))
        return { ...s, queue: [...s.queue, ...fresh], remaining: fresh.length ? s.remaining : s.queue.length }
      })
    })
  }, [loaded, token, key, fail])

  const commit = useCallback(() => {
    setState((s) => (s && s.queue.length ? { ...s, queue: s.queue.slice(1), remaining: s.remaining - 1, decided: [s.queue[0], ...s.decided] } : s))
  }, [])

  const restore = useCallback((): ReviewItem | null => {
    const item = loaded?.decided[0] ?? null
    if (item) setState((s) => (s ? { ...s, queue: [item, ...s.queue], remaining: s.remaining + 1, decided: s.decided.slice(1) } : s))
    return item
  }, [loaded])

  const current = loaded?.queue[0] ?? null
  const failed = failure?.key === key ? failure.message : null
  let position: QuickQueue['position'] = null
  if (loaded && current) {
    const group = loaded.groups.find((g) => g.expected_class_id === current.expected_class_id)
    const inGroup = loaded.decided.filter((d) => d.expected_class_id === current.expected_class_id).length + 1
    position = { inGroup, groupSize: Math.max(group?.count ?? 0, inGroup), total: loaded.decided.length + loaded.remaining }
  }

  return {
    loading: !loaded && !failed,
    error: failed,
    current,
    position,
    decidedCount: loaded?.decided.length ?? 0,
    canUndo: (loaded?.decided.length ?? 0) > 0,
    commit,
    restore,
    lastDecided: loaded?.decided[0] ?? null,
  }
}
