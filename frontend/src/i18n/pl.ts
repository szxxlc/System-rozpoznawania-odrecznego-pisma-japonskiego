import { plural } from './plural'

// Source of truth for the UI strings: en.ts must have exactly the same shape (`Dict`).
// Messages that need values are functions; plural nouns go through `plural` (never concatenate in components).
const characters = (n: number) => plural('pl', n, { one: 'znak', few: 'znaki', many: 'znaków' })
// After "z" (out of N): genitive.
const charactersGenitive = (n: number) => plural('pl', n, { one: 'znaku', few: 'znaków', many: 'znaków' })

export const pl = {
  common: {
    locale: 'pl-PL',
    send: 'Wyślij',
    sending: 'Wysyłanie…',
    skip: 'Pomiń',
    clear: 'Wyczyść',
    replay: 'Odtwórz',
    sampleReplayAria: 'Zapis próbki',
    writingAreaAria: 'Pole do pisania znaku',
    writeCharacter: 'Napisz znak: ',
    templateAria: (character: string, romaji: string) => `Wzorzec znaku ${character} (${romaji})`,
  },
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
  errors: {
    network: 'Nie udało się wysłać – sprawdź połączenie i spróbuj ponownie.',
    too_large: 'Zapis jest za duży – wyczyść pole i napisz znak ponownie.',
    invalid: 'Próbka ma niepoprawny format.',
    conflict: 'Coś poszło nie tak po stronie serwera – spróbuj ponownie.',
    no_consent: 'Nie udało się zapisać zgody – sprawdź połączenie i spróbuj ponownie.',
    server: 'Coś poszło nie tak po stronie serwera – spróbuj ponownie.',
  },
  participantCode: {
    label: 'Twój kod uczestnika:',
    copy: 'Kopiuj',
    copied: 'Skopiowano.',
    copyFailed: 'Nie udało się skopiować – zaznacz kod i skopiuj go ręcznie.',
    saveHint: 'Zapisz ten kod. Jeśli wrócisz na innym urządzeniu, wpiszesz go, żeby kontynuować.',
  },
  strokeOrder: {
    alt: (character: string) => `Kolejność kresek znaku ${character}`,
    caption: 'Kolejność kresek:',
  },
  notFound: {
    title: 'Nie znaleziono strony',
    home: 'Wróć na stronę główną',
  },
  consent: {
    title: 'Zgoda na udział w zbieraniu danych',
    notPersistent:
      'Twoja przeglądarka nie pozwala zapamiętać zgody – po zamknięciu karty trzeba będzie zaakceptować ją ponownie.',
    withdrawnNotice: 'Zgoda dla tego identyfikatora została wycofana – udziel jej ponownie.',
    withdrawalError: 'Nie udało się zapisać wycofania zgody – sprawdź połączenie i spróbuj ponownie.',
    optionalQuestions: 'Pytania opcjonalne',
    handednessLegend: 'Którą ręką piszesz?',
    levelLegend: 'Jak dobrze znasz japoński?',
    handedness: { right: 'Prawą', left: 'Lewą', other: 'Inną' },
    level: { none: 'Wcale', beginner: 'Podstawowo', intermediate: 'Średnio', advanced: 'Zaawansowanie', native: 'Ojczysty' },
    preferNotToSay: 'Wolę nie podawać',
    givenOn: (date: string, version: string) => `Zgoda udzielona ${date} (wersja ${version}).`,
    codeInFooter: 'Kod uczestnika widzisz na dole strony. Podaj go w wiadomości, jeśli chcesz skorzystać ze swoich praw (np. usunięcia próbek).',
    next: 'Dalej',
    confirmWithdraw: 'Na pewno wycofać zgodę?',
    yesWithdraw: 'Tak, wycofaj',
    cancel: 'Anuluj',
    withdraw: 'Wycofaj zgodę',
    lookup: {
      open: 'Pisałeś(-aś) już wcześniej? Wpisz swój kod uczestnika',
      label: 'Kod uczestnika',
      check: 'Sprawdź kod',
      found: (code: string) => `Znaleziono kod ${code}. Zaakceptuj zgodę poniżej, żeby pisać dalej jako ta sama osoba.`,
      errors: {
        not_found: 'Nie znaleziono kodu, sprawdź go.',
        ambiguous: 'Ten kod pasuje do więcej niż jednej osoby – napisz do nas, a wskażemy właściwy.',
        invalid: 'Kod ma 12 znaków (cyfry 0-9 i litery A-F), np. 3F6C-1A52-9B0E.',
        network: 'Nie udało się sprawdzić kodu – sprawdź połączenie i spróbuj ponownie.',
        server: 'Nie udało się sprawdzić kodu – spróbuj ponownie za chwilę.',
      },
    },
  },
  writing: {
    title: 'Napisz znak z pamięci',
    skip: 'Pomiń znak',
    // Development aid only (shown in dev builds).
    captureSummary: (strokes: number, points: number, device: string, pressure: string) =>
      `Kreski: ${strokes} · punkty: ${points} · urządzenie: ${device} · nacisk: ${pressure}`,
    pointerTypes: { mouse: 'mysz', pen: 'rysik', touch: 'dotyk' },
  },
  collection: {
    summaryTitle: 'Seria zakończona',
    summary: (saved: number, skipped: number) =>
      `Dziękujemy! Zapisano ${saved} ${characters(saved)}, pominięto ${skipped} ${characters(skipped)}.`,
    newSeries: 'Nowa seria',
    title: 'Zbieranie danych',
    intro:
      'Zobaczysz po kolei każdy znak kana razem z wzorcem – przepisz go, kopiując wzorzec. Każdy znak zapisuje się od razu po kliknięciu „Wyślij”, więc możesz przerwać serię i wrócić do niej później.',
    alreadyHave: (n: number, total: number) => `Masz już ${n} z ${total} ${charactersGenitive(total)}.`,
    continueSeries: (done: number, total: number) => `Kontynuuj serię (${done} / ${total})`,
    restart: 'Zacznij od nowa',
    repetitions: 'Liczba powtórzeń',
    start: 'Zaczynam',
    copyTitle: 'Przepisz znak',
    progressAria: 'Postęp serii',
    position: (n: number, total: number) => `Znak ${n} / ${total}`,
    hideStrokes: 'Ukryj kolejność kresek',
    showStrokes: 'Pokaż kolejność kresek',
    pause: 'Przerwij',
  },
  result: {
    title: 'Wynik',
    noSample: 'Nie ma jeszcze żadnej zapisanej próbki. Wybierz tryb:',
    savedTitle: 'Próbka zapisana',
    recognizing: 'Rozpoznawanie znaku…',
    notFound: 'Nie znaleziono zapisanej próbki.',
    recognitionFailed: 'Nie udało się rozpoznać znaku.',
    retry: 'Spróbuj ponownie',
    nextCharacter: 'Następny znak',
    mockModel: 'To wersja testowa – wynik nie pochodzi jeszcze z prawdziwego modelu rozpoznawania pisma.',
    template: 'Wzorzec',
    yourWriting: 'Twój zapis',
    expected: 'Znak do napisania:',
    recognized: 'Rozpoznany znak:',
    correct: '✓ Poprawnie',
    incorrect: '✗ Niepoprawnie',
    saving: 'Zapisywanie…',
    accept: 'Akceptuję wynik',
    changeToIncorrect: 'Zmieniam na niepoprawnie',
    changeToCorrect: 'Zmieniam na poprawnie – napisałem dobrze',
    feedbackError: 'Nie udało się zapisać oceny – sprawdź połączenie i spróbuj ponownie.',
    feedbackTaken: 'Ocena tej próbki została już zapisana.',
    passed: 'Zaliczone',
    failed: 'Niezaliczone',
    modelFusion: 'Połączenie obu modeli',
    modelOffline: 'Model offline (obraz znaku)',
    modelOnline: 'Model online (ruch pisaka)',
    allModelsCorrect: 'Oba modele rozpoznały zadany znak.',
    noModelCorrect: 'Żaden model nie rozpoznał zadanego znaku.',
    onlyModelsCorrect: (models: string) => `Zadany znak rozpoznał tylko: ${models}.`,
  },
}

export type Dict = typeof pl
