import { plural } from './plural'

// Source of truth for the UI strings: en.ts must have exactly the same shape (`Dict`).
// Messages that need values are functions; plural nouns go through `plural` (never concatenate in components).
export const pl = {
  layout: {
    homeAria: 'MOMO – strona główna',
    mainNavAria: 'Główna nawigacja',
    navConsent: 'Zgoda',
    navWrite: 'Ćwiczenie',
    navCollect: 'Zbieranie danych',
    languageSwitcherAria: 'Język',
  },
  apiStatus: {
    checking: 'API: sprawdzanie…',
    ok: 'API: połączono',
    down: 'API: niedostępne',
  },
  collection: {
    // Example of a plural message with a value: "5 znaków"
    characters: (n: number) => `${n} ${plural('pl', n, { one: 'znak', few: 'znaki', many: 'znaków' })}`,
  },
}

export type Dict = typeof pl
