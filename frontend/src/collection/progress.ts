export const PROGRESS_KEY = 'momo.collection.v1'

/** State of an unfinished collection series; `plan` holds class ids in writing order, `index` the next one. */
export type Progress = {
  version: 1
  plan: number[]
  index: number
  repetitions: number
  savedCount: number
  skippedCount: number
  startedAt: string
}

// Used only when the browser refuses to store data (the series then survives within this tab only).
let memory: Progress | null = null

function isProgress(value: unknown): value is Progress {
  const p = value as Progress | null
  return (
    !!p &&
    p.version === 1 &&
    Array.isArray(p.plan) &&
    p.plan.every((id) => Number.isInteger(id)) &&
    Number.isInteger(p.index) &&
    p.index >= 0 &&
    p.index <= p.plan.length &&
    Number.isInteger(p.repetitions) &&
    Number.isInteger(p.savedCount) &&
    Number.isInteger(p.skippedCount) &&
    typeof p.startedAt === 'string'
  )
}

/** The saved series, or null when there is none or the stored value is corrupt. */
export function loadProgress(): Progress | null {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY)
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    return isProgress(parsed) ? parsed : null
  } catch {
    return memory
  }
}

export function saveProgress(progress: Progress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress))
  } catch {
    memory = progress
  }
}

export function clearProgress(): void {
  memory = null
  try {
    localStorage.removeItem(PROGRESS_KEY)
  } catch {
    // nothing stored
  }
}
