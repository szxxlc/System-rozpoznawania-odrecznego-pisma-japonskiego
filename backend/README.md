# backend

API w Pythonie (FastAPI + SQLite): walidacja i trwały zapis próbek pisma. Później: predykcja przez adapter modelu, zapis oceny użytkownika, panel weryfikacji i eksport danych.

- Każda wysłana próbka jest zapisywana **przed** wywołaniem modelu – błąd predykcji nie może zgubić danych.
- Próbka jest walidowana wspólnym kodem z [`shared/`](../shared/) (pakiet `kana-shared`, instalowany jako edytowalny).
- Dane (baza) leżą poza repozytorium – ścieżka ustawiana w `.env`.

## Wymagania

- [uv](https://docs.astral.sh/uv/)
- Python 3.12 (uv pobierze go samodzielnie)

## Instalacja

```bash
cd backend
uv sync
```

## Konfiguracja

Skopiuj `.env.example` do `.env` i ustaw wartości (zmienne środowiskowe z prefiksem `KANA_` mają pierwszeństwo nad plikiem):

| Zmienna | Opis |
|---|---|
| `KANA_DATA_DIR` | katalog na bazę `kana.sqlite3` (wymagana) |
| `KANA_CORS_ORIGINS` | dozwolone originy frontendu, rozdzielone przecinkami (domyślnie brak) |
| `KANA_MAX_BODY_BYTES` | limit rozmiaru żądania w bajtach (domyślnie 1048576) |

`KANA_DATA_DIR` musi leżeć **poza repozytorium** – aplikacja nie uruchomi się, jeśli wskazuje katalog wewnątrz niego. Katalog jest tworzony przy starcie.

## Uruchomienie

```bash
uv run uvicorn kana_backend.main:create_app --factory --reload
```

Dokumentacja interaktywna (Swagger): <http://localhost:8000/docs>.

## API

| Endpoint | Opis | Kody odpowiedzi |
|---|---|---|
| `GET /api/health` | sprawdzenie, czy serwer działa | 200 |
| `POST /api/samples` | zapis próbki (JSON zgodny z [`sample.schema.json`](../shared/sample.schema.json)) | 201 zapisano, 200 ta sama próbka wysłana ponownie, 409 to samo `sample_id` z inną treścią, 413 za duże żądanie, 422 błędna próbka |

Klient nie wysyła pól `inference`, `feedback` i `review` – ustawia je serwer ([kontrakt danych](../docs/kontrakt-danych.md)). Błąd 422 ma postać `{"detail": ["opis błędu", ...]}`.

## Testy i lint

```bash
uv run pytest
uv run ruff check .
uv run ruff format --check .
```
