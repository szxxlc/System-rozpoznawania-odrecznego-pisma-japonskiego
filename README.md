# System rozpoznawania odręcznego pisma japońskiego

System rozpoznawania odręcznego pisma japońskiego z mechanizmem pozyskiwania danych do doskonalenia modeli AI.

Projekt realizowany w ramach kursu **Algorytmy sztucznej inteligencji w Przemyśle 4.0** (Politechnika Wrocławska, Informatyczne Systemy Automatyki, specjalność Inteligentne Systemy Przemysłu 4.0).

## Idea

1. Aplikacja prosi o napisanie pojedynczego znaku (hiragana / katakana).
2. Użytkownik pisze go myszą, rysikiem lub palcem – zapisywana jest **pełna trajektoria pisania** (punkty `x, y, t` z podziałem na kreski).
3. Model AI rozpoznaje znak, aplikacja pokazuje wynik i wzorzec.
4. Użytkownik może zaakceptować ocenę lub ją zmienić (Human-in-the-Loop).
5. Każda próbka jest zapisywana – osobno: predykcja AI, decyzja użytkownika i (po weryfikacji) faktyczna etykieta.
6. Zweryfikowane próbki tworzą zbiór uczący; z tych samych trajektorii generowane są obrazy, co pozwala porównać rozpoznawanie **online** i **offline**.

Uczestnik dostaje po zgodzie **kod uczestnika** (`XXXX-XXXX-XXXX`, pierwsze 12 cyfr szesnastkowych jego identyfikatora). Wpisany na innym urządzeniu pozwala pisać dalej jako ta sama osoba (podział zbioru po autorach pozostaje poprawny), a aplikacja pokazuje postęp ze wszystkich wizyt i w trybie zbierania danych zaczyna od brakujących znaków. Szczegóły: [instrukcja dla piszących](docs/instrukcja-dla-piszacych.md), [backend](backend/README.md).

## Struktura repozytorium

| Katalog | Zawartość |
|---|---|
| [`frontend/`](frontend/) | aplikacja MOMO (React + Vite) – zgoda, pisanie, wynik |
| [`backend/`](backend/) | API FastAPI – zapis próbek, predykcja, ocena użytkownika |
| [`ml/`](ml/) | preprocessing, rasteryzacja, trening i ewaluacja modeli (TensorFlow/Keras) |
| [`shared/`](shared/) | wspólne kontrakty: zestaw klas i schemat próbki |
| [`docs/`](docs/) | raporty, dokumentacja danych, treść zgody, wdrożenie |
| [`deploy/`](deploy/) | usługi systemd, skrypty Pi i kopii zapasowych |

## Uruchomienie lokalne (Windows)

Poniższa instrukcja pozwala uruchomić aplikację w trybie deweloperskim na Windows (PowerShell). Szczegółowa konfiguracja poszczególnych modułów pozostaje w ich dokumentacji.

### Wymagania

- Git
- [uv](https://docs.astral.sh/uv/getting-started/installation/) i Python 3.12 (uv może pobrać tę wersję automatycznie)
- [Node.js 24](https://nodejs.org/) z npm

### 1. Pobranie repozytorium

```powershell
git clone https://github.com/szxxlc/System-rozpoznawania-odrecznego-pisma-japonskiego.git
cd System-rozpoznawania-odrecznego-pisma-japonskiego
```

### 2. Backend

Z katalogu głównego repozytorium:

```powershell
cd backend
uv sync --locked
Copy-Item .env.example .env
notepad .env
```

W `.env` ustaw `KANA_DATA_DIR` na rzeczywistą ścieżkę poza repozytorium, np. `C:/Users/TWOJA_NAZWA/kana-data` (zastąp `TWOJA_NAZWA` nazwą użytkownika). Katalog zostanie utworzony automatycznie. Pozostaw `KANA_CORS_ORIGINS=http://localhost:5173` i `KANA_PREDICTOR=mock`. W trybie deweloperskim `KANA_FRONTEND_DIST` powinno pozostać nieustawione. Opcjonalnie skonfiguruj `KANA_REVIEWER_TOKENS` zgodnie z [instrukcją backendu](backend/README.md).

Uruchom API:

```powershell
uv run uvicorn kana_backend.main:create_app --factory --reload
```

Pozostaw terminal otwarty. Sprawdź [stan API](http://localhost:8000/api/health) oraz [dokumentację Swagger](http://localhost:8000/docs).

### 3. Frontend

Otwórz drugi terminal w katalogu głównym tego samego repozytorium:

```powershell
cd frontend
npm ci
npm run dev
```

Otwórz <http://localhost:5173>. Domyślnie Vite przekazuje żądania `/api` do backendu na porcie 8000, więc nie trzeba konfigurować `VITE_API_URL`. Jeśli tworzysz plik `.env` na podstawie `.env.example`, pozostaw tę zmienną pustą przy standardowej konfiguracji.

Aplikacja działa z atrapą predyktora; uruchomienie jej nie wymaga treningu modelu ani pobrania danych uczestników.

### 4. Testy automatyczne

W terminalu w katalogu `backend/`:

```powershell
uv run pytest
uv run --with matplotlib --with "tensorflow-cpu>=2.17,<2.21" python -m pytest ../ml ../shared
```

W terminalu w katalogu `frontend/`:

```powershell
npm test
npm run build
```

Polecenia testowe odpowiadają konfiguracji CI (`.github/workflows/ci.yml`).

### Najczęstsze problemy

| Problem | Co sprawdzić |
|---|---|
| `uv` lub `npm` nie jest rozpoznawany | Zainstaluj narzędzie, otwórz nowy terminal i sprawdź `uv --version`, `node --version`, `npm --version`. |
| Backend nie startuje z powodu ścieżki danych | Ustaw `KANA_DATA_DIR` na katalog poza repozytorium; sprawdź uprawnienia do zapisu. |
| Frontend nie łączy się z API | Sprawdź, czy backend działa na `localhost:8000` i czy `VITE_API_URL` nie wskazuje na inny serwer. |
| PowerShell blokuje `npm.ps1` | Użyj `npm.cmd ci`, `npm.cmd run dev` lub `npm.cmd test` albo uruchom polecenia w CMD. |
| Windows blokuje załadowanie biblioteki DLL | Sprawdź komunikat błędu i historię ochrony Windows (np. Smart App Control). Używaj zaufanego środowiska; nie wyłączaj zabezpieczeń na potrzeby projektu. |
| Port 8000 lub 5173 jest zajęty | Zatrzymaj poprzednią instancję aplikacji lub inny proces korzystający z portu; uruchom ponownie oba komponenty. |

### Dokumentacja szczegółowa

- [Backend – konfiguracja, API, panel recenzji](backend/README.md)
- [Frontend – konfiguracja, interfejs i skrypty](frontend/README.md)
- [ML – przygotowanie danych, podział, trening i ewaluacja](ml/README.md)
- [Wdrożenie produkcyjne](docs/wdrozenie.md)

**Uwaga:** instrukcja została opracowana na podstawie konfiguracji i dokumentacji repozytorium. Pełne uruchomienie na czystym klonie pod Windows nie zostało jeszcze zweryfikowane. Nie dodawaj do repozytorium `.env`, tokenów, baz danych ani eksportów próbek.

## Wdrożenie

Produkcja (Raspberry Pi, systemd, Cloudflare Tunnel, GitHub Actions, kopie zapasowe): [docs/wdrozenie.md](docs/wdrozenie.md).

## Materiał do raportu KM III

Zrzuty ekranu aplikacji oraz opis przepływu i architektury: [docs/km3/README.md](docs/km3/README.md).

## Dane

Repozytorium jest publiczne. **Dane od osób piszących nigdy nie trafiają do gita** – są przechowywane poza repozytorium i wykluczone w `.gitignore`.

## Autorzy

Paulina Szulc, Adrian Goral, Mateusz Zubrzycki – prowadzący: dr inż. Teodor Niżyński.
