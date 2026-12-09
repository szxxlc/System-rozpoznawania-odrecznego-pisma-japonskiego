import { apiFetch } from '../api'
import type { HandwritingSample } from '../types/sample'

export type ReviewRecord = NonNullable<HandwritingSample['review']>
export type ReviewStatus = ReviewRecord['status']

export type ReviewItem = {
  sample_id: string
  received_at: string
  expected_class_id: number
  expected_character: string
  mode: HandwritingSample['task']['mode']
  pointer_type: HandwritingSample['device']['pointer_type']
  predicted_class_id: number | null
  predicted_character: string | null
  ai_marked_correct: boolean | null
  user_final_marked_correct: boolean | null
  status: ReviewStatus
  verified_class_id: number | null
  usable_for_training: boolean
  reviewer: string | null
}

export type ReviewList = { total: number; items: ReviewItem[] }

export type ReviewDecision = {
  status: ReviewStatus
  verified_class_id: number | null
  usable_for_training: boolean
  notes: string | null
}

export type HistoryEntry = { reviewer: string; created_at: string; review: ReviewRecord }

export type ReviewDetail = HandwritingSample & { received_at: string; history: HistoryEntry[] }

/** Query parameters accepted by the list endpoint; empty values mean "no filter". */
export const FILTER_KEYS = [
  'expected_class_id',
  'predicted_class_id',
  'user_changed',
  'pointer_type',
  'mode',
  'status',
] as const
export type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>

export const PAGE_SIZE = 50

export type ReviewResult<T> =
  | { ok: true; data: T }
  | {
      ok: false
      // unauthorized: bad token; disabled: the server has no reviewer tokens (404 "not found")
      kind: 'unauthorized' | 'disabled' | 'not_found' | 'invalid' | 'network' | 'server'
      detail?: string[]
    }

const TOKEN_KEY = 'momo.reviewer.v1'
let memoryToken: string | null = null

// sessionStorage can be blocked: keep the token in memory then (it lasts until the tab closes anyway).
export function getToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? memoryToken
  } catch {
    return memoryToken
  }
}

export function setToken(token: string): void {
  memoryToken = token
  try {
    sessionStorage.setItem(TOKEN_KEY, token)
  } catch {
    // memory fallback above
  }
}

export function clearToken(): void {
  memoryToken = null
  try {
    sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // nothing stored
  }
}

async function reviewFetch<T>(
  token: string,
  path: string,
  init: RequestInit = {},
  read: (response: Response) => Promise<T> = (response) => response.json() as Promise<T>,
): Promise<ReviewResult<T>> {
  let response: Response
  try {
    response = await apiFetch(path, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    })
  } catch {
    return { ok: false, kind: 'network' }
  }
  if (response.ok) return { ok: true, data: await read(response) }
  if (response.status === 401) return { ok: false, kind: 'unauthorized' }
  const body = await response.json().then(
    (b: { detail?: unknown }) => b,
    () => undefined,
  )
  if (response.status === 404) {
    return { ok: false, kind: body?.detail === 'sample not found' ? 'not_found' : 'disabled' }
  }
  if (response.status === 422) {
    const detail = Array.isArray(body?.detail)
      ? body.detail.map(String)
      : typeof body?.detail === 'string'
        ? [body.detail]
        : undefined
    return { ok: false, kind: 'invalid', detail }
  }
  return { ok: false, kind: 'server' }
}

/** Filters and ordering of the quick review queue (the list page does not use them). */
export type QueueFilters = { mode?: string; pointer_type?: string; writer?: string }
type ListParams = Filters & QueueFilters & { sort?: 'newest' | 'class' }
const LIST_KEYS = [...FILTER_KEYS, 'writer', 'sort'] as const

const filterQuery = (params: ListParams) => {
  const query = new URLSearchParams()
  for (const key of LIST_KEYS) if (params[key]) query.set(key, params[key])
  return query
}

export function listSamples(token: string, filters: ListParams, offset = 0): Promise<ReviewResult<ReviewList>> {
  const query = filterQuery(filters)
  query.set('limit', String(PAGE_SIZE))
  query.set('offset', String(offset))
  return reviewFetch(token, `/api/review/samples?${query}`)
}

/** The quick review queue: unreviewed samples, grouped by the expected character (kana order). */
export const listQueue = (token: string, filters: QueueFilters, offset = 0) =>
  listSamples(token, { ...filters, status: 'unreviewed', sort: 'class' }, offset)

export type QueueGroup = { expected_class_id: number; count: number }

export function listQueueGroups(
  token: string,
  filters: QueueFilters,
): Promise<ReviewResult<{ groups: QueueGroup[]; total: number }>> {
  return reviewFetch(token, `/api/review/queue/groups?${filterQuery({ ...filters, status: 'unreviewed' })}`)
}

export function getSample(token: string, sampleId: string): Promise<ReviewResult<ReviewDetail>> {
  return reviewFetch(token, `/api/review/samples/${encodeURIComponent(sampleId)}`)
}

export function decide(
  token: string,
  sampleId: string,
  decision: ReviewDecision,
): Promise<ReviewResult<ReviewRecord>> {
  return reviewFetch(token, `/api/review/samples/${encodeURIComponent(sampleId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(decision),
  })
}

/** Undoing a decision is a regular decision that puts the sample back in the unreviewed queue. */
export const UNREVIEWED_DECISION: ReviewDecision = {
  status: 'unreviewed',
  verified_class_id: null,
  usable_for_training: false,
  notes: null,
}

export type ExportStatus = ReviewStatus | 'all'

/** Body of the export endpoints; omitted fields mean "no filter" (statuses: verified and usable for training). */
export type ExportRequest = {
  statuses?: ExportStatus[]
  since?: string
  until?: string
  pointers?: ReviewItem['pointer_type'][]
  modes?: ReviewItem['mode'][]
  writers?: string[]
}

export type ExportPreview = {
  samples: number
  writers: number
  classes: number
  training_ready: boolean
  warnings: string[]
  /** Normalized filters as the server applied them (values are a list or the string "all"). */
  filters: Record<string, unknown>
}

export type ExportEvent = {
  id: number
  reviewer: string
  created_at: string
  filters: Record<string, unknown>
  samples: number
  dataset_version: string
  sha256: string
}

const postJson = (body: ExportRequest): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export function previewExport(token: string, request: ExportRequest): Promise<ReviewResult<ExportPreview>> {
  return reviewFetch(token, '/api/review/exports/preview', postJson(request))
}

const FALLBACK_EXPORT_NAME = 'export.zip'

function filenameOf(response: Response): string {
  const header = response.headers?.get('Content-Disposition') ?? ''
  return /filename="?([^";]+)"?/i.exec(header)?.[1] ?? FALLBACK_EXPORT_NAME
}

export function downloadExport(
  token: string,
  request: ExportRequest,
): Promise<ReviewResult<{ blob: Blob; filename: string }>> {
  return reviewFetch(token, '/api/review/exports', postJson(request), async (response) => ({
    blob: await response.blob(),
    filename: filenameOf(response),
  }))
}

export function listExports(token: string): Promise<ReviewResult<ExportEvent[]>> {
  return reviewFetch(token, '/api/review/exports')
}
