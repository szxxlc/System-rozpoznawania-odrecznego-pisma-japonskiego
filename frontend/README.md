# frontend

Aplikacja webowa **MOMO** (React + Vite + TypeScript): zgoda, pole do pisania znaków, ekran wyniku i panel recenzji. Zgoda, pole do pisania, wysyłka próbek i ekran wyniku działają.

## Wymagania

Node.js 24.

## Instalacja i uruchomienie

```bash
cd frontend
npm install
npm run dev
```

Aplikacja działa pod http://localhost:5173. Backend musi działać na `localhost:8000` – żądania `/api` są przekazywane do niego przez proxy Vite (zob. [backend/README.md](../backend/README.md)).

## Konfiguracja

Zmienne środowiskowe (wzór w `.env.example`):

| Zmienna | Znaczenie |
|---|---|
| `VITE_API_URL` | adres API; puste = ten sam origin (w dev proxy `/api`), inaczej pełny URL |

## Skrypty

| Polecenie | Działanie |
|---|---|
| `npm run build` | sprawdzenie typów i build produkcyjny do `dist/` |
| `npm run lint` | Oxlint |
| `npm run gen:types` | ponowne wygenerowanie `src/types/sample.ts` z `shared/sample.schema.json` (po każdej zmianie schematu; plik jest generowany, nie edytować ręcznie) |
| `npm run fetch:kanjivg` | ponowne pobranie diagramów kolejności kresek do `public/kanjivg/` |
| `npm test` | testy (Vitest + Testing Library); `npm run test:watch` – tryb ciągły |

## Struktura

- `src/router.tsx` – trasy: `/` (zgoda), `/write` (ćwiczenie), `/collect` (zbieranie danych), `/result` (wynik; trzy ostatnie za `RequireConsent`), `/review`, `/review/quick`, `/review/export` i `/review/:sampleId` (panel recenzji, bez `RequireConsent`, bez linku w nawigacji), pozostałe → „Nie znaleziono strony”.
- `src/i18n/` – wersje językowe PL/EN (zob. „Wersje językowe (i18n)”).
- `src/consent.ts`, `src/writer.ts`, `src/device.ts` – zgoda, identyfikator autora i metadane urządzenia (zob. „Zgoda i identyfikator autora”).
- `src/components/` – `Layout` (nagłówek, nawigacja, stopka), `ApiStatus` (stan połączenia z API), `ButtonLink`, `CharacterTemplate` i `StrokeOrder` (zob. „Wzorce znaków”).
- `src/pages/` – ekrany: `ConsentPage`, `WritingPage` (ćwiczenie), `CollectionPage` (seria zbierania danych), `ResultPage` (zob. „Ekran wyniku”), `NotFoundPage`.
- `src/sample.ts`, `src/session.ts`, `src/draw.ts` – składanie próbki, identyfikator sesji i losowanie znaku (zob. „Tryby pisania i wysyłanie próbek”).
- `src/useSampleSubmission.ts` – wysyłanie próbki (zgoda, bezpieczne ponawianie, błędy) wspólne dla ćwiczenia i serii.
- `src/collection/` – `plan.ts` (kolejność serii) i `progress.ts` (zapis postępu); zob. „Seria zbierania danych”.
- `src/api.ts` – klient API (`apiFetch`, `getHealth`, `postSample`, `postPredict`, `postFeedback` i funkcje zgody).
- `src/review/` – panel recenzji (zob. „Panel recenzji”).
- `src/handwriting/` – pole do pisania: `strokeRecorder.ts` (czysta logika zapisu kresek), `renderStrokes.ts` (czyste rysowanie kresek), `StrokeReplay.tsx` (podgląd i odtwarzanie zapisu, używany w panelu recenzji i na ekranie wyniku) i `HandwritingCanvas.tsx` (zdarzenia wskaźnika); zob. „Pole do pisania”.
- `src/types/sample.ts` – typy próbki wygenerowane ze schematu (`npm run gen:types`).
- `src/classes.ts` – zestaw klas wczytywany bezpośrednio z `shared/classes.json` (alias `@shared`), bez kopii danych; pomocnicze `classById`, `strokeOrderFile`, `strokeOrderUrl`.

## Wersje językowe (i18n)

Bez biblioteki: własny, typowany mechanizm w `src/i18n/`.

- `pl.ts` – źródło prawdy: obiekt `pl` i `type Dict = typeof pl`. `en.ts` to `const en: Dict`, więc brakujący lub nadmiarowy klucz to błąd kompilacji. Komunikaty z wartościami to funkcje (`(n) => string`), bez sklejania tekstu w komponentach.
- Liczba mnoga – `plural(lang, n, forms)` z `plural.ts` (`Intl.PluralRules`): `pl` wymaga form `{ one, few, many }`, `en` – `{ one, other }` (typ `PluralForms`). To jedyna implementacja (zastąpiła `pluralPl`).
- `language.ts` – czysta logika: `detectLanguage()` (zapisany wybór z `localStorage` pod kluczem `momo.lang.v1`, w przeciwnym razie `navigator.language` zaczynające się od `pl` → `pl`, każdy inny → `en`; przy zablokowanym storage wraca do języka przeglądarki), `storeLanguage`, `applyDocumentLanguage` (`<html lang>`).
- `LanguageProvider` (kontekst, w `main.tsx` i `renderAt` w `test-helpers.tsx`) oraz hooki `useT()` (`{ t, lang, setLang, plural }`) i `useLang()` (`{ lang, setLang }`). Zmiana języka nie dotyka `writer_id` ani stanu zgody.
- `components/LanguageSwitcher.tsx` – przełącznik PL | EN w nagłówku (`role="group"`, przyciski z `aria-pressed`).
- **Nowy tekst**: dodaj klucz w `pl.ts` i `en.ts`, użyj `const { t } = useT()` i `t.sekcja.klucz`. **Nowy język**: dopisz go do `LANGS` w `language.ts`, dodaj słownik (`const xx: Dict`) do `dictionaries` w `context.ts`, formy liczby mnogiej do `PluralForms`, plik zgody (`zgoda.xx.md`) do `consent.ts`.
- Testy: `renderAt(path, lang = 'pl')` z `test-helpers.tsx` startuje aplikację w danym języku (domyślnie polskim); `test-setup.ts` czyści zapisany język po każdym teście.
- **Zakres** – w słownikach (sekcje `common`, `layout`, `apiStatus`, `errors`, `participantCode`, `strokeOrder`, `notFound`, `consent`, `writing`, `collection`, `result`) jest cały tekst widoczny dla uczestnika: ekrany `ConsentPage`, `WritingPage`, `CollectionPage`, `ResultPage`, `NotFoundPage`, komponenty (`ParticipantCode`, `StrokeOrder`, `CharacterTemplate`, `HandwritingCanvas`, `StrokeReplay`) oraz komunikaty błędów wysyłania z `useSampleSubmission` (`SubmissionError` to klucz `t.errors`, tekst jest wybierany przy renderowaniu, więc zmiana języka działa od razu). Daty (`consent.givenOn`) używają `t.common.locale` (`pl-PL` / `en-GB`). Treść zgody to osobne pliki `docs/zgoda*.md`.
- **Panel recenzji zostaje po polsku** (`src/review/` bez zmian). Współdzielony `StrokeReplay` korzysta z `useT()`, dlatego trasa `/review` jest owinięta w `FixedLanguage lang="pl"` (`src/i18n/FixedLanguage.tsx`, w `router.tsx`): wszystko pod nią dostaje język polski niezależnie od przełącznika.
- **Strażnicy** – `i18n/dictionaries.test.ts` sprawdza, że `pl` i `en` mają te same klucze (też w czasie wykonania) oraz że w `src/pages`, `src/components`, `src/handwriting` i `src/useSampleSubmission.ts` (poza testami) nie ma polskich znaków diakrytycznych, czyli tekst nie wraca na stałe do kodu. `i18n/english.test.tsx` renderuje każdy ekran po angielsku i sprawdza, że zmiana języka nie zmienia `writer_id` ani zgody. Testy pojedynczych komponentów używają `renderIn(ui, lang)` z `test-helpers.tsx`.

## Zgoda i identyfikator autora

- **Źródło tekstu** – `docs/zgoda.md` (PL) i `docs/zgoda.en.md` (EN; alias `@docs`, import `?raw`, renderowane przez `react-markdown`). Oba pliki mają tę samą strukturę (nagłówek `## Tekst dla uczestnika`, linia `> ☐ …`, ostatnia linia `[ przycisk ]`). `src/consent.ts` parsuje oba i udostępnia `consentFor(lang)` (`participantText`, `checkboxLabel`, `startLabel`) oraz jedną wspólną `consentVersion`. **Strażnik wersji**: jeśli `consent_version` w obu plikach się różni, moduł rzuca błąd przy imporcie (pilnuje tego też `consent.test.ts`). Nowa zgoda = edycja obu plików + ta sama nowa `consent_version`; wszyscy użytkownicy akceptują ją ponownie. Zmiana języka sama w sobie nie unieważnia zgody (ta sama wersja).
- **Język zgody** – `Writer.consent_language` (`'pl'`/`'en'`) to język tekstu, który uczestnik zobaczył przy akceptacji (`acceptConsent(info, lang, writerId?)`). `POST /api/consents` dostaje go jako `language` (przy pierwszej akceptacji i przy ponownej po zmianie wersji, także przy ponowieniu zapisu z `useSampleSubmission`); rekordy sprzed tego pola wysyłają zapis bez `language`.
- **Zapis lokalny** – w `localStorage` pod kluczem `momo.writer.v1`: `writer_id`, `consent_version`, `accepted_at` (ISO) oraz opcjonalne `writer_info` (ręka, znajomość japońskiego; „Wolę nie podawać” = `null`) i `consent_recorded` (czy serwer potwierdził zapis tej zgody; rekordy sprzed tego pola traktowane są jak `false`). Z każdą próbką idzie `consent_version`.
- **Identyfikator** – losowy UUID v4 z `crypto.getRandomValues` (a nie `crypto.randomUUID`, który wymaga bezpiecznego kontekstu), więc działa też przez http w sieci lokalnej (np. tablety). **Kod uczestnika** (tak nazywa go zgoda v2) to pierwsze 12 cyfr szesnastkowych identyfikatora wielkimi literami, `XXXX-XXXX-XXXX` (`src/participantCode.ts`: `formatCode` i `normalizeCode`, która ignoruje wielkość liter, myślniki i spacje). Komponent `ParticipantCode` w stopce `Layout` pokazuje go stale (gdy istnieje autor) z przyciskiem „Kopiuj” (Clipboard API; przy braku dostępu komunikat z prośbą o ręczne skopiowanie) i informacją „Zapisz ten kod…”. Użytkownik podaje go w wiadomości do administratora, by skorzystać ze swoich praw (np. usunięcia próbek).
- **Kontynuacja na innym urządzeniu** – ekran zgody ma link „Pisałeś(-aś) już wcześniej? Wpisz swój kod uczestnika”: pole z etykietą, przycisk „Sprawdź kod” i komunikaty błędów w `role="alert"` (404 „Nie znaleziono kodu, sprawdź go.”, 409 – prośba o kontakt, błąd sieci – ponów). Po sukcesie (`POST /api/writers/lookup`) akceptacja zgody zapisuje znaleziony `writer_id` (`acceptConsent(info, writerId)`), a zgoda jest zapisywana na serwerze jak zwykle.
- **Zapis zgody na serwerze** (dowód RODO, [backend](../backend/README.md)) – po zaakceptowaniu zgody ekran zgody wysyła `POST /api/consents` (`writer_id`, `consent_version`, `accepted_at`) i przy sukcesie ustawia `consent_recorded`. Niepowodzenie nie blokuje przejścia dalej: `WritingPage` przed wysłaniem próbki sama zapisuje zgodę, jeśli `consent_recorded` jest `false`; gdy to się nie uda, próbka nie jest wysyłana, a użytkownik widzi „Nie udało się zapisać zgody – sprawdź połączenie i spróbuj ponownie.” (kolejne „Wyślij” ponawia zapis). Odpowiedź 403 na próbkę (serwer nie ma zgody) powoduje ponowny zapis zgody i jedną powtórkę tej samej próbki. Podniesienie `consent_version` powoduje nowy zapis dla tego samego `writer_id`.
- **Zgoda wycofana na serwerze** – gdy serwer odpowie 409 na zapis zgody (ten `writer_id` został wycofany), aplikacja zapomina identyfikator i wraca na ekran zgody z komunikatem „Zgoda dla tego identyfikatora została wycofana – udziel jej ponownie.”; kolejna zgoda dostaje nowy `writer_id`.
- **Wycofanie zgody** – przycisk „Wycofaj zgodę” (z potwierdzeniem) wymaga połączenia: najpierw wysyła `POST /api/consents/withdraw`, a dopiero po potwierdzeniu serwera usuwa zapis lokalny; przy błędzie zgoda zostaje i pojawia się komunikat „Nie udało się zapisać wycofania zgody – sprawdź połączenie i spróbuj ponownie.”. Kolejna akceptacja nadaje nowy identyfikator. Gdy przeglądarka blokuje `localStorage`, zgoda trzymana jest w pamięci do zamknięcia karty, a ekran wyświetla ostrzeżenie.
- **Ochrona tras** – `/write`, `/collect` i `/result` przekierowują na `/`, dopóki zgoda w bieżącej wersji nie jest udzielona (`RequireConsent`, który przekazuje w stanie routera adres docelowy `from`).
- **Metadane urządzenia** – `deviceInfo()` (`user_agent`, `platform`) jest dołączane do każdej próbki.
- **Prywatność** – nie zbieramy imienia, e-maila ani innych danych osobowych; identyfikator jest losowy i pseudonimowy.
- **Zgoda v2** – obejmuje administratora, okres przechowywania i prawa uczestnika (#47).

## Panel recenzji

Panel dla osób weryfikujących próbki (zadanie #25) jest pod adresem `<adres aplikacji>/review`. Nie ma linku w nawigacji i nie wymaga zgody uczestnika – chroni go token recenzenta.

- **Logowanie** – formularz „Token recenzenta” i przycisk „Zaloguj”. Token to wartość z `KANA_REVIEWER_TOKENS` po stronie backendu ([backend/README.md](../backend/README.md)); trafia do `sessionStorage` (`momo.reviewer.v1`), więc znika po zamknięciu karty, a „Wyloguj” usuwa go od razu. Każde żądanie niesie `Authorization: Bearer <token>`. Odrzucenie tokenu przez serwer (401) wraca do formularza z komunikatem; gdy serwer nie ma skonfigurowanych tokenów (404), panel informuje, że jest wyłączony.
- **Lista** (`/review`) – filtry: znak zadany, znak rozpoznany, „Zmiana oceny przez użytkownika” (tak/nie: użytkownik ocenił inaczej niż AI), urządzenie, tryb, status. Filtry są w adresie (`?status=verified&mode=collection`), więc widok można wkleić komuś innemu. Tabela pokazuje znaki z romaji, oceny AI i użytkownika, status, faktyczny znak, przydatność do treningu i recenzenta; najnowsze próbki są na górze, „Więcej” dociąga kolejne po 50, a nad tabelą widać łączną liczbę próbek.
- **Szczegóły** (`/review/:sampleId`, link z daty w tabeli) – podgląd zapisu kresek (`StrokeReplay`; „Odtwórz” animuje kreski w rzeczywistym czasie, a przy ustawieniu systemu „ogranicz ruch” rysuje je od razu), znak zadany i rozpoznany (z `top_k`), oceny, urządzenie, tryb i daty. Formularz decyzji: „Faktycznie napisany znak” (domyślnie aktualnie zweryfikowany albo zadany), „Przydatna do treningu” (domyślnie zaznaczone), „Notatki” oraz przyciski „Zweryfikuj”, „Odrzuć” (nie do treningu) i „Cofnij do niezweryfikowanej”. Błędy walidacji z serwera (422) są wyświetlane pod formularzem. Po decyzji szczegóły są wczytywane ponownie, a „Historia decyzji” pokazuje kto, kiedy i co zdecydował. „Wróć do listy” zachowuje filtry.
- **Szybka weryfikacja** (`/review/quick`, link „Szybka weryfikacja” w nawigacji panelu, zadanie #77) – kolejka próbek **niezweryfikowanych** pogrupowanych według znaku zadanego (najpierw wszystkie あ, potem い itd.; `GET /api/review/samples?status=unreviewed&sort=class` i `GET /api/review/queue/groups`). Filtry: tryb, urządzenie i kody uczestników (kilka po przecinku), stosowane przyciskiem „Zastosuj filtry” (nieznany kod → komunikat serwera). Licznik „X z Y w tej grupie / Z łącznie”. Zapis kresek odtwarza się sam po pokazaniu próbki; tempo 1× / 2× / 4× jest zapamiętane w `localStorage` (`momo.reviewer.speed.v1`, przy zablokowanym magazynie w pamięci karty), a po zakończeniu animacji kreski są kolorowe z numerem i strzałką kierunku. Obok widać wzorcowy diagram kolejności kresek (KanjiVG) znaku zadanego, znak zadany z romaji, rozpoznany, urządzenie i tryb. Decyzje (każda zapisuje się od razu i przechodzi do następnej próbki):
  - **OK** – `verified`, znak zadany, do treningu;
  - **Odrzuć** – `rejected`, nie do treningu; opcjonalny powód (przyciski „kolejność/kierunek”, „nieczytelny”, „inne”) trafia do notatki;
  - **Inny znak** – wybór jednej z 92 klas (wyszukiwanie po romaji lub po samym znaku), potem `verified` z wybraną klasą, do treningu;
  - **Cofnij** – wysyła decyzję `unreviewed` dla ostatnio ocenionej próbki i wraca do niej; można cofać kolejno kilka decyzji (stos obowiązuje w bieżącej sesji i znika po zmianie filtrów).

  Błąd 401 wylogowuje, inne błędy są pokazywane pod filtrami, a próbka zostaje na ekranie. Skróty klawiszowe (wyłączone podczas pisania w polu i przy otwartym wyborze znaku): → lub Enter = OK, ← lub Backspace = Odrzuć, I = Inny znak, Z = Cofnij, Spacja = odtwórz ponownie, 1 / 2 / 4 = tempo; lista jest widoczna na stronie, a przyciski (min. 48 px) działają myszą i dotykiem. Dowolną próbkę z listy można nadal otworzyć i zmienić jej decyzję w szczegółach (#25).

Decyzje można zmieniać; każda trafia do historii, a `reviewer` i `reviewed_at` ustawia serwer ([kontrakt danych](../docs/kontrakt-danych.md)).

## Wygląd MOMO

Kolory: różowy `#e86d6b` (`momo-pink`), zielony `#85f772` (`momo-green`; nagłówek i obrys fokusu), neutralne odcienie slate; tylko jasny motyw. Styl i logo pochodzą z aplikacji Pauliny Szulc z pracy inżynierskiej i są używane za zgodą zespołu.

## Wzorce znaków

Wzorce dla wszystkich 92 klas kana pochodzą wyłącznie z `shared/classes.json`.

- **Wzorzec znaku** – krój [Klee One](https://github.com/fontworks-fonts/Klee) (font podręcznikowy, projekt Fontworks), licencja SIL OFL 1.1, © The Klee Project Authors. Dostarczany przez pakiet `@fontsource/klee-one` (waga 600; przeglądarka pobiera tylko potrzebne fragmenty). W Tailwindzie dostępny jako klasa `font-kana`.
- **Kolejność kresek** – diagramy SVG z projektu [KanjiVG](https://kanjivg.tagaini.net), autor Ulrich Apel, licencja [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), wydanie `r20260714`. 92 pliki w `public/kanjivg/` są użyte bez zmian; szczegóły i uznanie autorstwa w [public/kanjivg/README.md](public/kanjivg/README.md). Odtworzenie: `npm run fetch:kanjivg`.

Komponenty:

- `CharacterTemplate` (`classId`, opcjonalnie `size`) – wzorzec znaku w stałym kwadracie, z `aria-label` „Wzorzec znaku あ (a)”.
- `StrokeOrder` (`classId`, opcjonalnie `size`) – diagram kolejności kresek z podpisem z linkami do KanjiVG i licencji.

Obecnie ich demo jest na ekranie `/write`; docelowo posłużą w trybie zbierania danych (#10) i na ekranie wyniku (#13).

## Pole do pisania

`HandwritingCanvas` zapisuje pełną trajektorię pisma przez Pointer Events, niezależnie od urządzenia (mysz, palec, rysik). Przekazuje ją w `onChange` jako `{ strokes, canvas, pointerType, clearCount }` (typy ze schematu próbki); wysyłka do API to zadanie #10.

Zapisywane dane punktu: `x`, `y` – piksele CSS względem lewego górnego rogu pola; `t` – milisekundy od pierwszego dotknięcia w próbce (nie maleje także między kreskami); `p` – nacisk tylko dla rysika (`pointerType === 'pen'`), dla myszy i palca `null`. Pole ma kwadrat do 360 px (mniejszy na wąskim ekranie); rozmiar ustalany jest przy montowaniu i po „Wyczyść”, nigdy w trakcie pisania. Rysowanie uwzględnia wysokie DPI (bufor = rozmiar × `devicePixelRatio`, przerysowanie po zmianie DPR).

Zasady:

- Kreska zaczyna się na `pointerdown` głównym przyciskiem (`button === 0`) i kończy na `pointerup`, `pointercancel`, `lostpointercapture` albo gdy punkt wypada poza pole (taki punkt nie jest zapisywany; dalsze ruchy ignorowane do następnego dotknięcia).
- Obsługiwany jest jeden wskaźnik naraz: ignorowane są wskaźniki niegłówne (drugi palec) oraz `pointerdown` w trakcie kreski.
- Pierwsza kreska próbki ustala typ urządzenia (`pointer_type`); wskaźniki innego typu są ignorowane do „Wyczyść” (przy okazji odrzucenie dłoni przy rysiku).
- Ignorowane: unoszenie rysika (ruch bez dotyku), gumka rysika (`button 5`), przycisk boczny i prawy.
- Limity ze schematu: do 64 kresek i 5000 punktów w kresce; nadmiar jest pomijany.
- `getCoalescedEvents()` (gęstsze próbki) jest używane, gdy dostępne; brak w iOS Safari < 18.2 i poza bezpiecznym kontekstem (zwykłe `http` w sieci lokalnej, wymaga HTTPS) – wtedy zapisywane są zwykłe zdarzenia.
- Pole ma `touch-action: none`, blokadę zaznaczania i menu kontekstowego, a `html`/`body` `overscroll-behavior: none`, żeby pisanie nie przewijało strony.

W trybie deweloperskim (`npm run dev`) pod polem widać podsumowanie zapisu (kreski, punkty, urządzenie, ostatni nacisk) i ukryty element `data-testid="drawing-json"` z bieżącym JSON-em (dla testów w przeglądarce).

### Test na tablecie lub telefonie w sieci lokalnej

```bash
npm run dev -- --host
```

Otwórz `http://<IP komputera>:5173` na urządzeniu w tej samej sieci (Windows może zapytać o zaporę – zezwól w sieci prywatnej). Backend jest osiągany przez proxy Vite, więc nie trzeba go wystawiać osobno. Uwaga: przez `http` brak `getCoalescedEvents()`, więc trajektoria jest rzadsza niż pod HTTPS.

## Tryby pisania i wysyłanie próbek

Dwa tryby mają osobne ekrany:

| Trasa | Tryb | Co widzi użytkownik | Zapisane w `task` |
|---|---|---|---|
| `/write` (`WritingPage`) | ćwiczenie | nazwa znaku (romaji) i alfabet; bez wzorca i kolejności kresek – pisanie z pamięci; po wysłaniu ekran wyniku | `mode: "exercise"`, `reference_glyph_shown: false`, `stroke_order_shown: false` |
| `/collect` (`CollectionPage`) | zbieranie danych | seria wszystkich znaków (zob. „Seria zbierania danych”): romaji, alfabet, wzorzec znaku obok pola i diagram kolejności kresek z przełącznikiem; bez ekranu wyniku i bez predykcji | `mode: "collection"`, `reference_glyph_shown: true`, `stroke_order_shown`: czy diagram był widoczny w którymkolwiek momencie pisania znaku |

W ćwiczeniu znak jest losowany równomiernie spośród aktywnych klas, nigdy ten sam dwa razy z rzędu; „Pomiń znak” losuje inny znak bez wysyłania. Po udanym zapisie (201 lub 200) ćwiczenie przechodzi do `/result` ze stanem `{ sampleId, expectedClassId, mode, drawing }`; dalszy ciąg opisuje „Ekran wyniku”.

Bez zgody oba adresy przekierowują na ekran zgody, po której aplikacja wraca do żądanej strony razem z parametrami zapytania (np. `/collect?powtorzenia=2`); dozwolone cele powrotu to tylko ścieżki `/write` i `/collect`, brak celu lub każdy inny trafia na `/collect` (domyślny cel po zgodzie), a fragment `#...` jest odrzucany.

**Składanie próbki** (`buildSample` w `src/sample.ts`, czysta funkcja):

| Pole | Źródło |
|---|---|
| `schema_version` | `shared/sample.schema.json` – najnowsza wersja, czyli ostatni element `enum` w `properties.schema_version` (starsze schemat tylko akceptuje) |
| `sample_id`, `created_at` | ustalane przy pierwszej próbie wysłania danego znaku (zob. niżej) |
| `session_id` | `src/session.ts` – UUID jednej karty przeglądarki w `sessionStorage` (`momo.session.v1`); nowa karta = nowa sesja; gdy `sessionStorage` jest zablokowany, id trzymane w pamięci |
| `writer_id`, `consent_version`, `writer_info` | zapis uczestnika (`src/writer.ts`) |
| `app_version` | wersja z `package.json` wstrzyknięta przez Vite (`__APP_VERSION__`) |
| `class_set_version`, `task.expected_*` | `shared/classes.json` |
| `task.stroke_order_shown` | czy diagram kolejności kresek był widoczny w którymkolwiek momencie pisania znaku (ćwiczenie: zawsze `false`; seria: `true`, jeśli diagram był widoczny choćby chwilę przy danym znaku) |
| `device` | `pointer_type` z pola do pisania + `deviceInfo()` |
| `canvas`, `strokes`, `clear_count` | `HandwritingCanvas` |

**Bezpieczne ponawianie** (hook `useSampleSubmission`, wspólny dla ćwiczenia i serii)**.** `sample_id` i `created_at` powstają przy pierwszej próbie wysłania i razem z całym ciałem żądania są zapamiętane; ponowienie po błędzie wysyła dokładnie to samo ciało (backend odpowiada wtedy 200 zamiast tworzyć duplikat). Gdy użytkownik dorysuje coś po nieudanej próbie, powstaje nowa próbka z nowym `sample_id` (stary identyfikator z inną treścią dałby 409). Po odpowiedzi 409 zapamiętane ciało jest porzucane, więc kolejna próba też zbuduje próbkę z nowym `sample_id` (zamiast w nieskończoność powtarzać ten sam konflikt). Każdy nowy znak ma nowy `sample_id`, a pole do pisania jest po nim tworzone od nowa.

**Komunikaty błędów** (`role="alert"`):

| Sytuacja | Komunikat |
|---|---|
| brak połączenia | „Nie udało się wysłać – sprawdź połączenie i spróbuj ponownie.” (ponowienie wysyła to samo ciało) |
| 413 | „Zapis jest za duży – wyczyść pole i napisz znak ponownie.” |
| 422 | „Próbka ma niepoprawny format.” (szczegóły w `console.error`) |
| 409, 5xx | „Coś poszło nie tak po stronie serwera – spróbuj ponownie.” |

## Seria zbierania danych

Trasa `/collect` prowadzi osobę przez wszystkie 92 znaki w losowej kolejności. Link do udostępnienia: `https://momo.adrian-goral.dev/collect`; liczbę powtórzeń można ustawić w linku: `https://momo.adrian-goral.dev/collect?powtorzenia=2` (1, 2 lub 3; inna wartość oznacza 1, a na ekranie startowym można ją zmienić).

- **Ekran startowy** – krótki opis, lista „Liczba powtórzeń” i „Zaczynam”. Gdy jest zapisana nieskończona seria, zamiast tego pojawiają się „Kontynuuj serię (12 / 92)” (liczba napisanych lub pominiętych znaków) i „Zacznij od nowa” (kasuje zapis).
- **Plan serii** (`planSeries` w `src/collection/plan.ts`) – kolejność to `N` rund, a każda runda to niezależne tasowanie (Fisher–Yates) wszystkich aktywnych klas, więc każdy znak występuje raz na rundę (92 × `N` znaków). Ten sam znak nie występuje dwa razy z rzędu także na styku rund.
- **Ekran serii** – nagłówek „Przepisz znak”, romaji i alfabet, wzorzec, diagram kolejności kresek (domyślnie widoczny; przycisk „Ukryj kolejność kresek” / „Pokaż kolejność kresek”, `aria-pressed`, wybór obowiązuje także dla kolejnych znaków; próbka zapisuje, czy diagram był widoczny w którymkolwiek momencie pisania znaku), pasek postępu i „Znak 12 / 92”, pole do pisania (tworzone od nowa dla każdego znaku) oraz przyciski „Wyślij”, „Pomiń” i „Przerwij”. „Wyślij” zapisuje próbkę (ten sam mechanizm i komunikaty błędów co w ćwiczeniu) i od razu przechodzi do następnego znaku; nie ma ekranu wyniku ani wywołania predykcji. „Pomiń” przechodzi dalej bez wysyłania, „Przerwij” wraca na ekran startowy.
- **Zakończenie** – „Dziękujemy! Zapisano X znaków, pominięto Y.” i „Nowa seria”; zapis serii jest kasowany.
- **Zapis postępu** – w `localStorage` pod kluczem `momo.collection.v1`: `{ version, plan, index, repetitions, savedCount, skippedCount, startedAt }` (kolejność znaków jako identyfikatory klas, pozycja następnego znaku, liczniki). Zapisywany po każdym kroku; uszkodzony zapis jest ignorowany, a gdy przeglądarka blokuje pamięć, postęp trwa tylko do zamknięcia karty. Postęp serii jest lokalny (nie przenosi się między urządzeniami).
- **Znaki już napisane (ze wszystkich urządzeń)** – ekran startowy pobiera `POST /api/writers/progress` i pokazuje „Masz już X z 92 znaków” (liczba aktywnych klas). Przy starcie nowej serii `planSeries` dostaje zbiór napisanych klas: w pierwszej rundzie najpierw idą brakujące znaki (potasowane), potem napisane (też potasowane); kolejne rundy bez zmian. Gdy zapytanie się nie powiedzie, seria jest planowana jak dotąd, bez komunikatu.
- **Próbki** – każda ma `mode: "collection"`, `reference_glyph_shown: true`, `stroke_order_shown` równe `true`, jeśli diagram był widoczny w którymkolwiek momencie pisania danego znaku (także gdy został ukryty przed wysłaniem; „Wyczyść” tego nie zeruje, następny znak liczy się od nowa), i `session_id` bieżącej karty; schemat 1.1.0, zob. [docs/kontrakt-danych.md](../docs/kontrakt-danych.md).

## Ekran wyniku

Trasa `/result` (stan routera `{ sampleId, expectedClassId, mode, drawing }` z `WritingPage`; seria zbierania danych nie korzysta z tego ekranu). Bez tego stanu (np. odświeżenie strony) ekran pokazuje linki do obu trybów.

Przebieg:

1. Po wejściu aplikacja wywołuje `POST /api/samples/{id}/predict` i pokazuje „Rozpoznawanie znaku…”. Serwer zapisuje wynik raz, więc powtórne wywołanie (np. podwójny efekt w React StrictMode) jest bezpieczne.
2. Wynik: po lewej „Wzorzec” (`CharacterTemplate`), po prawej „Twój zapis” (`StrokeReplay` z przyciskiem „Odtwórz”); na wąskim ekranie jedno pod drugim. Pod spodem „Znak do napisania”, „Rozpoznany znak” i werdykt AI: „✓ Poprawnie” (rozpoznany znak = zadany) albo „✗ Niepoprawnie”. Nie pokazujemy wyniku procentowego ani listy `top_k`.
3. Użytkownik decyduje: „Akceptuję wynik” albo przycisk zmiany oceny („Zmieniam na poprawnie – napisałem dobrze” po werdykcie „Niepoprawnie”, „Zmieniam na niepoprawnie” po „Poprawnie”). Decyzja idzie do `POST /api/samples/{id}/feedback` (`user_final_marked_correct`); w trakcie wysyłania przyciski są wyłączone („Zapisywanie…”).
4. Po zapisaniu pojawia się „Zaliczone” albo „Niezaliczone” (fokus przechodzi na to potwierdzenie) i link „Następny znak” do tego samego trybu (`/write` lub `/collect`). Przed decyzją linku nie ma; wyjątek to błąd rozpoznawania.

**Semantyka decyzji.** `ai_marked_correct` wylicza serwer (`predicted_class_id == expected_class_id`); klient nigdy go nie wysyła. `user_final_marked_correct` to samoocena piszącego, a nie prawda o próbce – o tym, co faktycznie napisano, rozstrzyga recenzent w panelu ([kontrakt danych](../docs/kontrakt-danych.md)). Ponowne wysłanie tej samej decyzji jest bezpieczne (200).

**Wersja testowa.** Gdy `model_version` to `mock`, ekran pokazuje uwagę (`role="note"`): „To wersja testowa – wynik nie pochodzi jeszcze z prawdziwego modelu rozpoznawania pisma.”

**Błędy:**

| Sytuacja | Zachowanie |
|---|---|
| rozpoznawanie: brak połączenia, 503, 5xx | „Nie udało się rozpoznać znaku.” (`role="alert"`), „Spróbuj ponownie” oraz „Następny znak” |
| rozpoznawanie: 404 | „Nie znaleziono zapisanej próbki.” i „Następny znak” |
| zapis oceny: brak połączenia, 5xx, 404, 422 | „Nie udało się zapisać oceny – sprawdź połączenie i spróbuj ponownie.”; ten sam przycisk ponawia tę samą decyzję |
| zapis oceny: 409 „sample has no prediction yet” | ponowne rozpoznawanie |
| zapis oceny: 409 „feedback already recorded with a different decision” | „Ocena tej próbki została już zapisana.” i „Następny znak” |
