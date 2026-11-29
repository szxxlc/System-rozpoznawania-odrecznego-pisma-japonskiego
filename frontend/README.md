# frontend

Aplikacja webowa **MOMO** (React + Vite + TypeScript): zgoda, pole do pisania znaków i ekran wyniku. Obecnie to szkielet – treść zgody, pole do pisania i wynik pojawią się w kolejnych zadaniach.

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
| `npm run fetch:kanjivg` | ponowne pobranie diagramów kolejności kresek do `public/kanjivg/` |
| `npm test` | testy (Vitest + Testing Library); `npm run test:watch` – tryb ciągły |

## Struktura

- `src/router.tsx` – trasy: `/` (zgoda), `/write` (pisanie), `/result` (wynik), pozostałe → „Nie znaleziono strony”.
- `src/components/` – `Layout` (nagłówek, nawigacja, stopka), `ApiStatus` (stan połączenia z API), `ButtonLink`, `CharacterTemplate` i `StrokeOrder` (zob. „Wzorce znaków”).
- `src/pages/` – szkielety ekranów.
- `src/api.ts` – klient API (`apiFetch`, `getHealth`).
- `src/classes.ts` – zestaw klas wczytywany bezpośrednio z `shared/classes.json` (alias `@shared`), bez kopii danych; pomocnicze `classById`, `strokeOrderFile`, `strokeOrderUrl`.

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
