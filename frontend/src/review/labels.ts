import { classById } from '../classes'
import type { ExportStatus, ReviewItem, ReviewResult, ReviewStatus } from './reviewApi'

export const statusLabels: Record<ReviewStatus, string> = {
  unreviewed: 'niezweryfikowana',
  verified: 'zweryfikowana',
  rejected: 'odrzucona',
}

export const exportStatusLabels: Record<ExportStatus, string> = {
  verified: 'Zweryfikowane',
  rejected: 'Odrzucone',
  unreviewed: 'Niezweryfikowane',
  all: 'Wszystkie',
}

export const pointerLabels: Record<ReviewItem['pointer_type'], string> = {
  mouse: 'mysz',
  pen: 'rysik',
  touch: 'dotyk',
}

export const modeLabels: Record<ReviewItem['mode'], string> = {
  exercise: 'ćwiczenie',
  collection: 'zbieranie danych',
}

export const formatDate = (iso: string) => new Date(iso).toLocaleString('pl-PL')

/** "あ (a)" */
export function kanaLabel(classId: number): string {
  const { character, romaji } = classById(classId)
  return `${character} (${romaji})`
}

export const yesNo = (value: boolean | null) => (value === null ? '–' : value ? 'tak' : 'nie')

const asList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])

/** One-line summary of the filters an export was made with (server-normalized, see ExportPreview). */
export function filtersSummary(filters: Record<string, unknown>): string {
  const status = asList(filters.status)
  const pointers = asList(filters.pointer_type)
  const modes = asList(filters.mode)
  const writers = asList(filters.writers)
  const parts = [
    status.length ? `status: ${status.map((s) => statusLabels[s as ReviewStatus] ?? s).join(', ')}` : 'status: domyślnie (do treningu)',
    pointers.length && `urządzenia: ${pointers.map((p) => pointerLabels[p as ReviewItem['pointer_type']] ?? p).join(', ')}`,
    modes.length && `tryby: ${modes.map((m) => modeLabels[m as ReviewItem['mode']] ?? m).join(', ')}`,
    writers.length && `uczestnicy: ${writers.length}`,
    filters.since && `od: ${filters.since}`,
    filters.until && `do: ${filters.until}`,
  ]
  return parts.filter(Boolean).join('; ')
}

type Failure = Extract<ReviewResult<unknown>, { ok: false }>

/** User-facing text for a failed request (an unauthorized token is handled by logging out). */
export function failureMessage(failure: Failure): string {
  switch (failure.kind) {
    case 'unauthorized':
      return 'Nieprawidłowy token recenzenta.'
    case 'disabled':
      return 'Panel recenzji jest wyłączony na serwerze (brak skonfigurowanych tokenów).'
    case 'not_found':
      return 'Nie znaleziono próbki.'
    case 'network':
      return 'Brak połączenia z serwerem – spróbuj ponownie.'
    case 'invalid':
      return failure.detail?.join('; ') || 'Serwer odrzucił decyzję.'
    default:
      return 'Coś poszło nie tak po stronie serwera – spróbuj ponownie.'
  }
}
