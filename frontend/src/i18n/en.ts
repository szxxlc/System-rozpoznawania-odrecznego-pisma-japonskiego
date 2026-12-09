import type { Dict } from './pl'
import { plural } from './plural'

// A missing or extra key is a compile error: the shape is fixed by `Dict` (from pl.ts).
export const en: Dict = {
  layout: {
    homeAria: 'MOMO – home page',
    mainNavAria: 'Main navigation',
    navConsent: 'Consent',
    navWrite: 'Practice',
    navCollect: 'Data collection',
    languageSwitcherAria: 'Language',
  },
  apiStatus: {
    checking: 'API: checking…',
    ok: 'API: connected',
    down: 'API: unavailable',
  },
  collection: {
    characters: (n) => `${n} ${plural('en', n, { one: 'character', other: 'characters' })}`,
  },
}
