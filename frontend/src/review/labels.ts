import { classById } from '../classes'
import type { ReviewItem, ReviewResult, ReviewStatus } from './reviewApi'

export const statusLabels: Record<ReviewStatus, string> = {
  unreviewed: 'niezweryfikowana',
  verified: 'zweryfikowana',
  rejected: 'odrzucona',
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
