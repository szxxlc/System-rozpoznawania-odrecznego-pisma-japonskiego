# frontend

Aplikacja webowa **MOMO** (React + Vite + TypeScript): zgoda, pole do pisania znaków i ekran wyniku. Zgoda i pole do pisania działają; wysyłka próbek i wynik pojawią się w kolejnych zadaniach.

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

- `src/router.tsx` – trasy: `/` (zgoda), `/write` (pisanie), `/result` (wynik; obie za `RequireConsent`), pozostałe → „Nie znaleziono strony”.
- `src/consent.ts`, `src/writer.ts`, `src/device.ts` – zgoda, identyfikator autora i metadane urządzenia (zob. „Zgoda i identyfikator autora”).
- `src/components/` – `Layout` (nagłówek, nawigacja, stopka), `ApiStatus` (stan połączenia z API), `ButtonLink`, `CharacterTemplate` i `StrokeOrder` (zob. „Wzorce znaków”).
- `src/pages/` – szkielety ekranów.
- `src/api.ts` – klient API (`apiFetch`, `getHealth`).
- `src/handwriting/` – pole do pisania: `strokeRecorder.ts` (czysta logika zapisu kresek) i `HandwritingCanvas.tsx` (zdarzenia wskaźnika i rysowanie); zob. „Pole do pisania”.
- `src/types/sample.ts` – typy próbki wygenerowane ze schematu (`npm run gen:types`).
- `src/classes.ts` – zestaw klas wczytywany bezpośrednio z `shared/classes.json` (alias `@shared`), bez kopii danych; pomocnicze `classById`, `strokeOrderFile`, `strokeOrderUrl`.

## Zgoda i identyfikator autora

- **Źródło tekstu** – `docs/zgoda.md` (alias `@docs`, import `?raw`, renderowany przez `react-markdown`). `src/consent.ts` wyciąga z niego wersję (`consent_version`), tekst dla uczestnika, treść pola wyboru i napis przycisku. Nowa zgoda = edycja `docs/zgoda.md` + podniesienie `consent_version`; wszyscy użytkownicy akceptują ją ponownie.
- **Zapis lokalny** – w `localStorage` pod kluczem `momo.writer.v1`: `writer_id`, `consent_version`, `accepted_at` (ISO) oraz opcjonalne `writer_info` (ręka, znajomość japońskiego; „Wolę nie podawać” = `null`). Czas akceptacji jest tylko lokalny; z każdą próbką (#10) pójdzie `consent_version`.
- **Identyfikator** – losowy UUID v4 z `crypto.getRandomValues` (a nie `crypto.randomUUID`, który wymaga bezpiecznego kontekstu), więc działa też przez http w sieci lokalnej (np. tablety). Ekran zgody pokazuje pierwsze 8 znaków jako „kod uczestnika” (tak nazywa go zgoda v2) – użytkownik podaje go w wiadomości do administratora, by skorzystać ze swoich praw (np. usunięcia próbek).
- **Wycofanie zgody** – przycisk „Wycofaj zgodę” (z potwierdzeniem) usuwa zapis; kolejna akceptacja nadaje nowy identyfikator. Gdy przeglądarka blokuje `localStorage`, zgoda trzymana jest w pamięci do zamknięcia karty, a ekran wyświetla ostrzeżenie.
- **Ochrona tras** – `/write` i `/result` przekierowują na `/`, dopóki zgoda w bieżącej wersji nie jest udzielona (`RequireConsent`).
- **Metadane urządzenia** – `deviceInfo()` (`user_agent`, `platform`) będzie dołączane do próbek w #10.
- **Prywatność** – nie zbieramy imienia, e-maila ani innych danych osobowych; identyfikator jest losowy i pseudonimowy.
- **Znana luka** – tekst zgody w wersji 1 nie zawiera jeszcze danych kontaktowych administratora, okresu przechowywania ani informacji o prawach uczestnika; zostanie uzupełniony w wersji 2 przed wdrożeniem zdalnym (#23).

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
