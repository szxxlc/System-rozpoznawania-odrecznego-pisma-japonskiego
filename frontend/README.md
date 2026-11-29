# frontend

Aplikacja webowa **MOMO** (React + Vite + TypeScript): zgoda, pole do pisania znaków i ekran wyniku. Zgoda jest gotowa; pole do pisania i wynik pojawią się w kolejnych zadaniach.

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

- `src/router.tsx` – trasy: `/` (zgoda), `/write` (pisanie), `/result` (wynik; obie za `RequireConsent`), pozostałe → „Nie znaleziono strony”.
- `src/consent.ts`, `src/writer.ts`, `src/device.ts` – zgoda, identyfikator autora i metadane urządzenia (zob. „Zgoda i identyfikator autora”).
- `src/components/` – `Layout` (nagłówek, nawigacja, stopka), `ApiStatus` (stan połączenia z API), `ButtonLink`, `CharacterTemplate` i `StrokeOrder` (zob. „Wzorce znaków”).
- `src/pages/` – szkielety ekranów.
- `src/api.ts` – klient API (`apiFetch`, `getHealth`).
- `src/classes.ts` – zestaw klas wczytywany bezpośrednio z `shared/classes.json` (alias `@shared`), bez kopii danych; pomocnicze `classById`, `strokeOrderFile`, `strokeOrderUrl`.

## Zgoda i identyfikator autora

- **Źródło tekstu** – `docs/zgoda.md` (alias `@docs`, import `?raw`, renderowany przez `react-markdown`). `src/consent.ts` wyciąga z niego wersję (`consent_version`), tekst dla uczestnika, treść pola wyboru i napis przycisku. Nowa zgoda = edycja `docs/zgoda.md` + podniesienie `consent_version`; wszyscy użytkownicy akceptują ją ponownie.
- **Zapis lokalny** – w `localStorage` pod kluczem `momo.writer.v1`: `writer_id`, `consent_version`, `accepted_at` (ISO) oraz opcjonalne `writer_info` (ręka, znajomość japońskiego; „Wolę nie podawać” = `null`). Czas akceptacji jest tylko lokalny; z każdą próbką (#10) pójdzie `consent_version`.
- **Identyfikator** – losowy UUID v4 z `crypto.getRandomValues` (a nie `crypto.randomUUID`, który wymaga bezpiecznego kontekstu), więc działa też przez http w sieci lokalnej (np. tablety). Ekran zgody pokazuje pierwsze 8 znaków – użytkownik może go podać, by poprosić o usunięcie próbek.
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
