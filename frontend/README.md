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
| `npm test` | testy (Vitest + Testing Library); `npm run test:watch` – tryb ciągły |

## Struktura

- `src/router.tsx` – trasy: `/` (zgoda), `/write` (pisanie), `/result` (wynik), pozostałe → „Nie znaleziono strony”.
- `src/components/` – `Layout` (nagłówek, nawigacja, stopka), `ApiStatus` (stan połączenia z API), `ButtonLink`.
- `src/pages/` – szkielety ekranów.
- `src/api.ts` – klient API (`apiFetch`, `getHealth`).
- `src/classes.ts` – zestaw klas wczytywany bezpośrednio z `shared/classes.json` (alias `@shared`), bez kopii danych.

## Wygląd MOMO

Kolory: różowy `#e86d6b` (`momo-pink`), zielony `#85f772` (`momo-green`; nagłówek i obrys fokusu), neutralne odcienie slate; tylko jasny motyw. Styl i logo pochodzą z aplikacji Pauliny Szulc z pracy inżynierskiej i są używane za zgodą zespołu.
