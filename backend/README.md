# backend

API w Pythonie (FastAPI + SQLite): walidacja i trwały zapis próbek pisma, predykcja przez adapter modelu `kana-ml` (na razie atrapa) oraz zapis oceny użytkownika. Później: panel weryfikacji i eksport danych.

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
| `KANA_PREDICTOR` | wybór predyktora z pakietu `kana-ml` (domyślnie `mock`; prawdziwy model w zadaniu #27) |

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
| `POST /api/samples/{sample_id}/predict` | predykcja dla zapisanej próbki; zwraca sekcję `inference` | 200 predykcja (nowa lub zapisana wcześniej), 404 brak próbki, 503 błąd predyktora (próbka zostaje, można ponowić) |
| `POST /api/samples/{sample_id}/feedback` | ocena użytkownika `{"user_final_marked_correct": true\|false}`; zwraca sekcję `feedback` | 200 zapisano lub ta sama decyzja ponownie, 404 brak próbki, 409 brak predykcji albo inna decyzja niż zapisana, 422 błędne ciało żądania |

Klient nie wysyła pól `inference`, `feedback` i `review` – ustawia je serwer ([kontrakt danych](../docs/kontrakt-danych.md)). Błąd 422 ma postać `{"detail": ["opis błędu", ...]}`.

- `inference` jest zapisywane **raz**: kolejne wywołania `predict` zwracają zapisany wynik i nie uruchamiają modelu ponownie. Znak oczekiwany (`task.expected_*`) i przewidziany (`inference.predicted_*`) są przechowywane osobno, a `submission` pozostaje dokładnie tym, co wysłał klient.
- `feedback.ai_marked_correct` oblicza serwer (czy `predicted_class_id` równa się `expected_class_id`) – klient wysyła tylko swoją decyzję.
- Liczy się pierwsza decyzja użytkownika: ponowne wysłanie tej samej zwraca zapisany wynik, inna decyzja kończy się kodem 409.
- Tabela `samples` dostała kolumny `inference` i `feedback`. Migracji jeszcze nie ma (planowane z #25), więc przy nieaktualnej bazie aplikacja odmawia startu i wypisuje, których kolumn brakuje. Usuń wtedy plik `kana.sqlite3` (oraz `-wal`/`-shm`) z `KANA_DATA_DIR` – baza zostanie utworzona od nowa.

## Testy i lint

```bash
uv run pytest
uv run ruff check .
uv run ruff format --check .
```
