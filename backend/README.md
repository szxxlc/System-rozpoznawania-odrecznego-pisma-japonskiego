# backend

API w Pythonie (FastAPI + SQLite): walidacja i trwały zapis próbek pisma, predykcja przez adapter modelu `kana-ml` (na razie atrapa) oraz zapis oceny użytkownika. Panel weryfikacji (recenzja próbek) działa; później: eksport danych.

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
| `KANA_PREDICTOR` | wybór predyktora z pakietu `kana-ml`: `mock` (domyślnie, atrapa) albo wytrenowane modele rozdzielone przecinkami, główny pierwszy: `offline_cnn`, `online_bilstm`, `offline_cnn,online_bilstm`, albo `fusion` (połączenie obu modeli: średnia ważona ich prawdopodobieństw). Główny model (przy `fusion` wynik połączony) decyduje o wyniku „poprawnie/niepoprawnie”, pozostałe trafiają do `inference.other_models` |
| `KANA_FUSION_WEIGHT` | waga modelu offline (CNN) w fuzji, od 0 do 1, domyślnie 0,5; dobierana na zbiorze walidacyjnym przez `python -m kana_ml.fusion` (plik `app.json`) |
| `KANA_MODEL_DIR` | katalog z plikami modeli `<nazwa>.npz` (z `kana_ml.model_bundle`), np. `offline_cnn.npz`; musi leżeć poza repozytorium |
| `KANA_FRONTEND_DIST` | katalog z zbudowanym frontendem (`frontend/dist`); gdy ustawiony, API serwuje aplikację pod tym samym originem (domyślnie puste = tylko API) |
| `KANA_REVIEWER_TOKENS` | recenzenci panelu: pary `nazwa:token` rozdzielone przecinkami (domyślnie puste = panel wyłączony) |

`KANA_DATA_DIR` musi leżeć **poza repozytorium** – aplikacja nie uruchomi się, jeśli wskazuje katalog wewnątrz niego. Katalog jest tworzony przy starcie.

### Serwowanie frontendu

Z ustawionym `KANA_FRONTEND_DIST` ten sam proces serwuje pliki z `dist/` oraz `index.html` dla każdej innej ścieżki spoza `/api` (trasy React Routera: `/write`, `/collect`, `/review/<id>`). Nieznane ścieżki `/api/*` nadal zwracają JSON 404, a brakujący plik w `/assets/` – 404. Pliki z `/assets/` mają długi cache (nazwy z hashem), `index.html` – `no-cache`. Start kończy się błędem, jeśli w katalogu nie ma `index.html`. Użycie produkcyjne: [docs/wdrozenie.md](../docs/wdrozenie.md).

### Tokeny recenzentów

Panel weryfikacji (`/review` we frontendzie, endpointy `/api/review`) jest dostępny tylko z tokenem. Każdy recenzent ma własną parę `nazwa:token`:

```bash
python -c "import secrets; print(secrets.token_urlsafe(32))"   # wygeneruj token
```

```
KANA_REVIEWER_TOKENS=anna:<token-anny>,jan:<token-jana>
```

- Nazwa trafia do `review.reviewer` i do historii decyzji; tokeny nie są nigdzie logowane ani zwracane. Nazwy i tokeny muszą być niepuste i się nie powtarzać (błędny format zatrzymuje start z komunikatem bez wartości tokenów).
- Klient wysyła `Authorization: Bearer <token>`. Brak tokenów w konfiguracji = panel wyłączony (endpointy `/api/review` zwracają 404). Zły lub brakujący token = 401 `{"detail": "invalid reviewer token"}`.
- Wyciek tokenu: usuń go z `KANA_REVIEWER_TOKENS`, wstaw nowy i zrestartuj serwer.

## Uruchomienie

```bash
uv run uvicorn kana_backend.main:create_app --factory --reload
```

Dokumentacja interaktywna (Swagger): <http://localhost:8000/docs>.

## API

| Endpoint | Opis | Kody odpowiedzi |
|---|---|---|
| `GET /api/health` | sprawdzenie, czy serwer działa | 200 |
| `POST /api/samples` | zapis próbki (JSON zgodny z [`sample.schema.json`](../shared/sample.schema.json)) | 201 zapisano, 200 ta sama próbka wysłana ponownie, 403 brak zapisanej zgody autora, 409 to samo `sample_id` z inną treścią, 413 za duże żądanie, 422 błędna próbka |
| `POST /api/consents` | zapis zgody `{"writer_id", "consent_version", "accepted_at", "language"?}` (`writer_id` jak w schemacie próbki, `accepted_at` to czas klienta ze strefą – zapisywany tak, jak przyszedł; opcjonalne `language`: `pl` lub `en`, język tekstu zgody, który uczestnik zaakceptował – brak pola zapisuje `null`, inna wartość to 422); zwraca `{writer_id, consent_version, accepted_at, language, received_at, withdrawn_at}` | 201 zapisano, 200 ta sama zgoda wysłana ponownie (zwraca zapisany rekord; liczy się pierwszy zapis), 409 zgoda tego `writer_id` została wycofana, 422 błędne ciało |
| `POST /api/consents/withdraw` | wycofanie zgody `{"writer_id"}`: ustawia `withdrawn_at` (czas serwera) we wszystkich jeszcze aktywnych zgodach tego autora; zwraca `{writer_id, withdrawn}` (liczba zmienionych rekordów) | 200 (także dla nieznanego `writer_id` i przy ponowieniu: `withdrawn` = 0), 422 błędne ciało |
| `POST /api/writers/lookup` | wyszukanie autora po kodzie uczestnika `{"code"}`: kod to 12 cyfr szesnastkowych (wielkość liter, myślniki i spacje są ignorowane, np. `3F6C-1A52-9B0E`); zwraca `{"writer_id"}` | 200 znaleziono, 404 nieznany kod albo autor z wycofaną zgodą (identyczna odpowiedź), 409 kod pasuje do więcej niż jednego autora (nie zgadujemy), 422 kod nie ma 12 cyfr szesnastkowych |
| `POST /api/writers/progress` | postęp autora `{"writer_id"}`: zwraca `{"class_ids": [...], "count": n}` – posortowane, niepowtarzające się `expected_class_id` wszystkich zapisanych próbek autora (ze wszystkich urządzeń i wizyt) i ich liczba | 200 (także dla nieznanego `writer_id`: pusta lista), 422 błędne ciało |
| `POST /api/samples/{sample_id}/predict` | predykcja dla zapisanej próbki; zwraca sekcję `inference` | 200 predykcja (nowa lub zapisana wcześniej), 404 brak próbki, 503 błąd predyktora (próbka zostaje, można ponowić) |
| `POST /api/samples/{sample_id}/feedback` | ocena użytkownika `{"user_final_marked_correct": true\|false}`; zwraca sekcję `feedback` | 200 zapisano lub ta sama decyzja ponownie, 404 brak próbki, 409 brak predykcji albo inna decyzja niż zapisana, 422 błędne ciało żądania |

### Eksport danych z panelu

Eksport używa tego samego kodu co CLI `python -m kana_ml.export` (`build_export`) i czyta żywą bazę w trybie tylko do odczytu. Ciało żądania (wszystkie pola opcjonalne, nieznane pola = 422):

```json
{ "statuses": ["verified"], "since": "2026-11-01", "until": "2026-11-30",
  "pointers": ["touch"], "modes": ["exercise"], "writers": ["3F6C-1A52-9B0E"] }
```

- `statuses`: `verified`, `rejected`, `unreviewed` lub `all`; brak = domyślny eksport treningowy (`verified` + `usable_for_training`, `training_ready: true`). `since`/`until`: daty `RRRR-MM-DD`, `until` włącznie z całym dniem. `writers`: kody uczestników (wielkość liter, myślniki i spacje ignorowane).
- Archiwum budowane jest w pamięci – nic nie trafia na dysk serwera, a treść ani kody uczestników nie są logowane.
- Próbki autorów, którzy **wycofali zgodę, są zawsze pomijane** (flaga `include_withdrawn` nie jest wystawiona), także przy `statuses: ["all"]`.
- Każdy udany eksport zapisuje się w tabeli `export_events` (kto, kiedy, filtry, liczba próbek, `dataset_version`, `sha256`); podgląd i eksport z zerową liczbą próbek niczego nie zapisują. Wpisy tylko dopisujemy.
- **Prywatność:** pobrane archiwum zawiera dane uczestników (pismo, `writer_id`). Przechowuj je wyłącznie na zaszyfrowanym dysku, zgodnie z treścią zgody, i nie umieszczaj w repozytorium.

### Kod uczestnika i postęp

- **Kod uczestnika** to pierwsze 12 cyfr szesnastkowych `writer_id` (wyświetlane wielkimi literami jako `XXXX-XXXX-XXXX`). Jego pierwsze 8 znaków jest takie samo jak w dotychczasowym kodzie, więc wcześniejsze prośby o usunięcie danych nadal działają. Wyszukiwanie obejmuje tylko autorów z zapisaną i niewycofaną zgodą.
- **Dlaczego 12 znaków:** `writer_id` działa jak hasło (z samym `writer_id` można wycofać zgodę albo wysyłać próbki), a nie ograniczamy liczby żądań (system celowo nie zapisuje adresów IP). Krótszy kod (8 znaków, ok. 4 mld możliwości) dałoby się odgadnąć przez masowe wyszukiwania; 12 znaków (ok. 281 bln) czyni to nieopłacalnym.
- **Dlaczego POST:** kod i `writer_id` nie trafiają do adresów URL ani logów dostępowych serwera.
- Nieznany kod i autor z wycofaną zgodą (wycofanie jest ostateczne) dostają tę samą odpowiedź 404, a nieznany `writer_id` w endpoincie postępu – pustą listę, więc endpointy niczego o uczestnikach nie zdradzają.

### Zgody (dowód zgody RODO)

- Tabela `consents` ma jeden wiersz na parę (`writer_id`, `consent_version`): serwer zapisuje własny czas przyjęcia (`received_at`) i czas wycofania (`withdrawn_at`). Wiersze nie są nigdy usuwane ani nadpisywane poza ustawieniem `withdrawn_at`.
- Endpointy zgód **nie wymagają uwierzytelnienia** – `writer_id` to losowy identyfikator uczestnika (UUID), a nieznany identyfikator dostaje taką samą odpowiedź jak znany, więc endpoint niczego o uczestnikach nie zdradza.
- **Próbka wymaga zgody.** Przed zapisem **nowej** próbki serwer sprawdza (po walidacji, przed zapisem), czy istnieje niewycofana zgoda tego `writer_id` na wersję z `consent_version` próbki; w przeciwnym razie odpowiada 403 `{"detail": "consent not recorded"}`. Zgoda na inną wersję tekstu nie obejmuje próbki z nową wersją. Ponowne wysłanie próbki już zapisanej (identycznej) nadal zwraca 200, także po późniejszym wycofaniu zgody – serwer niczego wtedy nie dopisuje.
- **Wycofanie jest ostateczne** dla danego `writer_id`: ponowne przyjęcie zgody tego identyfikatora kończy się 409 `{"detail": "consent was withdrawn for this writer"}`. Aplikacja po wycofaniu zapomina identyfikator i przy kolejnej zgodzie tworzy nowy. Wycofanie nie usuwa próbek (usunięcie na prośbę uczestnika – [kontrakt danych](../docs/kontrakt-danych.md)).

### Panel weryfikacji

Wszystkie endpointy wymagają nagłówka `Authorization: Bearer <token>` (zob. „Tokeny recenzentów”).

| Endpoint | Opis | Kody odpowiedzi |
|---|---|---|
| `GET /api/review/samples` | lista próbek, najnowsze najpierw: `{ "total", "items": [...] }`; filtry: `expected_class_id`, `predicted_class_id`, `user_changed` (`true` – użytkownik zmienił ocenę AI, czyli jest `feedback` i `user_final_marked_correct` ≠ `ai_marked_correct`), `pointer_type`, `mode`, `status` (`unreviewed` obejmuje próbki bez `review`), `writer` (kod uczestnika: 12 pierwszych cyfr hex `writer_id`, wielkość liter, myślniki i spacje ignorowane); `sort`: `newest` (domyślnie, najnowsze pierwsze) lub `class` (kolejność znaków jak w `shared/classes.json`, w grupie najstarsze pierwsze – kolejka szybkiej weryfikacji); stronicowanie `limit` (1–200, domyślnie 50) i `offset` | 200, 401, 404 panel wyłączony, 422 błędny parametr lub nieznany kod uczestnika (`detail` to tekst) |
| `GET /api/review/queue/groups` | liczby próbek per zadany znak w kolejności znaków: `{ "groups": [{ "expected_class_id", "count" }], "total" }`; te same filtry co lista (w tym `writer`), `status` domyślnie `unreviewed` | 200, 401, 404, 422 |
| `GET /api/review/samples/{sample_id}` | pełny rekord (`submission` + `inference`, `feedback`, `review`), `received_at` i `history` (decyzje chronologicznie: `reviewer`, `created_at`, `review`) | 200, 401, 404 |
| `POST /api/review/samples/{sample_id}` | decyzja `{ "status": "verified"\|"rejected"\|"unreviewed", "verified_class_id": int\|null, "usable_for_training": bool, "notes": string\|null }`; zwraca zapisane `review` | 200, 401, 404, 422 |
| `POST /api/review/exports/preview` | podgląd eksportu dla filtrów (ciało jak niżej); zwraca `{ "samples", "writers", "classes", "training_ready", "warnings", "filters" }`; niczego nie zapisuje | 200, 401, 404, 422 błędny filtr, nieznany kod uczestnika lub brak próbek |
| `POST /api/review/exports` | eksport zbioru: archiwum ZIP (`samples.jsonl` + `manifest.json`), nagłówek `Content-Disposition: attachment; filename="<dataset_version>.zip"`; zapisuje wpis w historii | 200, 401, 404, 422 jak wyżej (nic nie zapisano) |
| `GET /api/review/exports` | historia eksportów, najnowsze najpierw: lista `{ "id", "reviewer", "created_at", "filters", "samples", "dataset_version", "sha256" }` | 200, 401, 404 |

- Recenzent i `reviewed_at` ustawia serwer (z tokenu i zegara), klient ich nie wysyła. Złożony rekord przechodzi `validate_sample`, więc obowiązują reguły schematu: `rejected` i `unreviewed` wymagają `usable_for_training = false`, `unreviewed` wymaga `verified_class_id = null`, `verified` wymaga znanej klasy. Naruszenie = 422 `{"detail": ["opis", ...]}`.
- **Cofnięcie** decyzji to zwykła decyzja `{ "status": "unreviewed", "verified_class_id": null, "usable_for_training": false, "notes": null }`: próbka wraca do kolejki `status=unreviewed`, a historia zachowuje obie decyzje.
- Recenzja jest **zmienna**: każda decyzja nadpisuje `samples.review` i dopisuje wiersz do tabeli `review_events` (tylko dopisywanie; wiersze nie są zmieniane ani usuwane) w jednej transakcji. Endpointy recenzji nigdy nie zmieniają `submission`, `inference` ani `feedback`.
- Kolumna `review` w bazie ma tę samą nazwę co sekcja rekordu, więc loader `kana_ml.samples` czyta ją bez zmian.

Klient nie wysyła pól `inference`, `feedback` i `review` – ustawia je serwer ([kontrakt danych](../docs/kontrakt-danych.md)). Błąd 422 ma postać `{"detail": ["opis błędu", ...]}`.

- `inference` jest zapisywane **raz**: kolejne wywołania `predict` zwracają zapisany wynik i nie uruchamiają modelu ponownie. Znak oczekiwany (`task.expected_*`) i przewidziany (`inference.predicted_*`) są przechowywane osobno, a `submission` pozostaje dokładnie tym, co wysłał klient.
- `feedback.ai_marked_correct` oblicza serwer (czy `predicted_class_id` równa się `expected_class_id`) – klient wysyła tylko swoją decyzję.
- Liczy się pierwsza decyzja użytkownika: ponowne wysłanie tej samej zwraca zapisany wynik, inna decyzja kończy się kodem 409.

## Migracje bazy

Schemat bazy zarządzany jest przez [Alembic](https://alembic.sqlalchemy.org) (`src/kana_backend/migrations/`, konfiguracja CLI w `alembic.ini`). Przy starcie aplikacja sama wykonuje `upgrade head`: świeża baza powstaje od razu w aktualnej wersji, a baza w starszej wersji jest uaktualniana; gdy jest aktualna, nic się nie dzieje. Adres bazy pochodzi z ustawień (`KANA_DATA_DIR`), nie z `alembic.ini`.

| Rewizja | Zmiana |
|---|---|
| `0001` | stan bazowy: tabela `samples` (z `inference` i `feedback`) |
| `0002` | kolumna `samples.review` i tabela `review_events` |
| `0003` | tabela `consents` (zapis zgód i ich wycofań po stronie serwera); uruchamia się sama przy starcie, istniejące próbki zostają, nie trzeba usuwać bazy |
| `0004` | tabela `export_events` (historia eksportów z panelu); istniejące dane bez zmian |
| `0005` | kolumna `consents.language` (język tekstu zgody: `pl` / `en`, nullable); istniejące zgody zostają z `NULL` |

Nowa migracja po zmianie modeli w `db.py` (z katalogu `backend/`, z ustawionym `KANA_DATA_DIR`):

```bash
uv run alembic revision -m "opis zmiany"   # utwórz pusty plik w migrations/versions/ i uzupełnij upgrade()/downgrade()
uv run alembic upgrade head                # (opcjonalnie) ręczne uaktualnienie bazy z ustawień
```

Migracje piszemy ręcznie (zmiany tabel SQLite przez `op.batch_alter_table`); `--autogenerate` też zadziała, ale wymaga dostępnej bazy w aktualnej wersji, a wynik trzeba przejrzeć. Test `test_migrations_match_the_models` pilnuje, żeby migracje dawały dokładnie ten schemat, który opisują modele.

**Baza sprzed Alembica.** Jeśli plik `kana.sqlite3` powstał przed wprowadzeniem migracji (ma tabele, ale nie ma tabeli `alembic_version`), aplikacja odmawia startu z jasnym komunikatem i niczego nie zmienia. Jednorazowo usuń wtedy plik `kana.sqlite3` (oraz `-wal`/`-shm`) z `KANA_DATA_DIR` – baza zostanie utworzona od nowa. Dotyczy to tylko lokalnych baz deweloperskich.

## Testy i lint

```bash
uv run pytest
uv run ruff check .
uv run ruff format --check .
```
