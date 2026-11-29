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

## Struktura repozytorium

| Katalog | Zawartość |
|---|---|
| [`frontend/`](frontend/) | aplikacja React (Vite) – pisanie, ćwiczenie, wynik |
| [`backend/`](backend/) | API FastAPI – zapis próbek, predykcja, ocena użytkownika |
| [`ml/`](ml/) | preprocessing, rasteryzacja, trening i ewaluacja modeli (TensorFlow/Keras) |
| [`shared/`](shared/) | wspólne kontrakty: zestaw klas i schemat próbki |
| [`docs/`](docs/) | raporty, dokumentacja danych, treść zgody |

## Uruchomienie

Backend: [backend/README.md](backend/README.md). Frontend pojawi się wraz ze szkieletem aplikacji (zadanie #6).

## Dane

Repozytorium jest publiczne. **Dane od osób piszących nigdy nie trafiają do gita** – są przechowywane poza repozytorium i wykluczone w `.gitignore`.

## Autorzy

Paulina Szulc, Adrian Goral, Mateusz Zubrzycki – prowadzący: dr inż. Teodor Niżyński.
