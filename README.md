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

## Uruchomienie

Backend: [backend/README.md](backend/README.md). Frontend: [frontend/README.md](frontend/README.md).

## Wdrożenie

Produkcja (Raspberry Pi, systemd, Cloudflare Tunnel, GitHub Actions, kopie zapasowe): [docs/wdrozenie.md](docs/wdrozenie.md).

## Materiał do raportu KM III

Zrzuty ekranu aplikacji oraz opis przepływu i architektury: [docs/km3/README.md](docs/km3/README.md).

## Dane

Repozytorium jest publiczne. **Dane od osób piszących nigdy nie trafiają do gita** – są przechowywane poza repozytorium i wykluczone w `.gitignore`.

## Autorzy

Paulina Szulc, Adrian Goral, Mateusz Zubrzycki – prowadzący: dr inż. Teodor Niżyński.
