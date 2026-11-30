import type { ReviewItem, ReviewStatus } from './reviewApi'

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
