# Kontrakt danych

Wspólny format danych dla frontendu, backendu i części AI. Pliki źródłowe:

- [`shared/classes.json`](../shared/classes.json) – zestaw klas,
- [`shared/sample.schema.json`](../shared/sample.schema.json) – schemat próbki (JSON Schema 2020-12),
- [`shared/sample_validation.py`](../shared/sample_validation.py) – walidacja (schemat + reguły dodatkowe),
- [`shared/examples/`](../shared/examples/) – przykłady poprawne i niepoprawne (dane syntetyczne).

## Zestaw klas `kana92-v1`

- 92 podstawowe znaki: 46 hiragany (`id` 0–45) i 46 katakany (`id` 46–91), w kolejności gojūon (a, i, u, e, o, ka, …, wa, wo, n).
- Hiragana o `id = k` i katakana o `id = k + 46` mają to samo romaji.
- **Identyfikatory są stałe** – nie zmieniamy kolejności ani nie używamy ponownie numerów. Nowy zestaw = nowa wersja (`class_set_version`).
- Wszystkie 92 klasy są aktywne przy zbieraniu danych: każda osoba pisze pełny zestaw, żeby dane od pierwszych autorów nadawały się do późniejszych eksperymentów na wszystkich klasach. Wstępne eksperymenty na mniejszej liczbie klas robimy przez filtrowanie w `ml/`, nie przez ograniczanie zbierania.

## Próbka

Jedna próbka = jeden napisany znak z **pełną trajektorią online**.

| Część | Kto ustawia | Zawartość |
|---|---|---|
| identyfikatory i wersje | frontend | `sample_id` (UUID tworzony przez klienta – ponowne wysłanie nie tworzy duplikatu), `session_id` (jedna karta przeglądarki), pseudonimowy `writer_id`, `created_at` (UTC), `app_version` (wersja frontendu z `package.json`), `class_set_version`, `consent_version` |
| `task` | frontend | `expected_class_id`, `expected_character`, `mode` (`exercise` – z pamięci, `collection` – zbieranie danych), `reference_glyph_shown` (czy był widoczny wzorzec), `stroke_order_shown` (czy diagram kolejności kresek KanjiVG był widoczny w którymkolwiek momencie pisania danej próbki, także jeśli autor ukrył go przed wysłaniem; wymagane od schematu 1.1.0) |
| `device`, `canvas` | frontend | `pointer_type` (`mouse` / `pen` / `touch`), rozmiar pola w px CSS, `device_pixel_ratio` |
| `strokes` | frontend | kreski w kolejności pisania; punkt = `x`, `y` (surowe px CSS względem lewego górnego rogu pola), `t` (ms od pierwszego dotknięcia), `p` (nacisk 0–1 lub `null`) |
| `clear_count`, `writer_info` | frontend | ile razy wyczyszczono pole; opcjonalnie ręka pisząca i poziom japońskiego |
| `inference` | backend | predykcja modelu: `model_version` (`mock` bez prawdziwego modelu), klasa, `score`, `top_k`, czas |
| `feedback` | backend (z decyzji użytkownika) | `ai_marked_correct`, `user_final_marked_correct` |
| `review` | recenzent (panel `/review`) | `status` (`unreviewed` / `verified` / `rejected`), `verified_class_id`, `usable_for_training`, `notes`; `reviewer` i `reviewed_at` ustawia serwer |

## Wersje schematu (`schema_version`)

| Wersja | Zmiana |
|---|---|
| `1.0.0` | pierwsza wersja |
| `1.1.0` | `task.stroke_order_shown` (boolean, wymagane) – czy podczas pisania widoczna była kolejność kresek |

Schemat akceptuje obie wersje, więc zapisane wcześniej próbki (także produkcyjne) nadal przechodzą walidację, m.in. przy recenzji. Nowi klienci wysyłają `1.1.0`; w `1.0.0` pole `stroke_order_shown` jest opcjonalne i zwykle go brak (dla takich próbek nie wiadomo, czy kolejność była widoczna). Najnowsza wersja jest ostatnim elementem `enum` w `schema_version`.

## Zgoda uczestnika

Dowodem zgody jest tabela `consents` w bazie backendu (nie jest częścią rekordu próbki): jeden wiersz na parę (`writer_id`, `consent_version`) z czasem przyjęcia podanym przez klienta (`accepted_at`), czasem odebrania przez serwer (`received_at`), językiem zaakceptowanego tekstu zgody (`language`: `pl` lub `en`; dowód, który tekst uczestnik przeczytał; `null` dla zgód sprzed wprowadzenia pola lub wysłanych bez niego) i opcjonalnym czasem wycofania (`withdrawn_at`). Język zapisuje się przy każdym przyjęciu, także przy ponownej zgodzie po zmianie `consent_version`; powtórne wysłanie tej samej zgody nie zmienia zapisanego języka (liczy się pierwszy zapis). Język nie jest częścią rekordu próbki. Frontend zapisuje zgodę przez `POST /api/consents`, a wycofanie przez `POST /api/consents/withdraw`.

- **Próbka wymaga zgody:** backend przyjmuje nową próbkę tylko wtedy, gdy ma niewycofaną zgodę tego samego `writer_id` na tę samą `consent_version` (inaczej 403). Zgoda na starszą wersję tekstu nie obejmuje próbek z nowszą.
- **Kod uczestnika i kontynuacja na innym urządzeniu:** kod to pierwsze 12 cyfr szesnastkowych `writer_id` (`XXXX-XXXX-XXXX`). Po jego wpisaniu na ekranie zgody (`POST /api/writers/lookup`) uczestnik pisze dalej jako ten sam `writer_id`, więc podział na zbiory po autorach nie rozdziela jego pisma. Endpointy są typu POST, żeby kod i `writer_id` nie trafiały do logów; kod ma 12 znaków, bo `writer_id` jest de facto hasłem, a nie ograniczamy liczby żądań. Postęp (`POST /api/writers/progress`) zwraca klasy z wszystkich zapisanych próbek autora. Szczegóły: [`backend/README.md`](../backend/README.md).
- Wycofanie jest ostateczne dla danego `writer_id`; nie usuwa już zapisanych próbek (te usuwa administrator na prośbę uczestnika). Szczegóły endpointów: [`backend/README.md`](../backend/README.md).

## Najważniejsze zasady

1. **Surowe dane zostają surowe.** Współrzędne nie są normalizowane przy zapisie; normalizacja jest częścią preprocessingu w `ml/` i ma wersję.
2. **Cztery różne informacje, cztery osobne pola:**
   - `expected_character` – o co prosiła aplikacja (nie dowód, co napisano),
   - `inference.predicted_character` – co rozpoznał model (zapisywane raz, nigdy nie nadpisywane),
   - `feedback.user_final_marked_correct` – samoocena użytkownika (nie jest etykietą treningową),
   - `review.verified_class_id` – co faktycznie napisano, po niezależnej weryfikacji (może być inny znak niż zadany).
3. **Recenzja jest zmienna, ale ma pełną historię.** Recenzent identyfikowany tokenem (nazwa z `KANA_REVIEWER_TOKENS`) zapisuje decyzję w panelu; każda kolejna nadpisuje `review`, a poprzednie zostają w tabeli `review_events` (tylko dopisywanie: kto, kiedy, jaka decyzja). `reviewer` i `reviewed_at` ustawia serwer, nigdy klient. `submission`, `inference` i `feedback` nie są przez recenzję zmieniane.
4. Do treningu trafiają tylko próbki z `review.status = verified` i `usable_for_training = true`.
5. `score` to wynik modelu (np. softmax), **nie** skalibrowane prawdopodobieństwo.
6. Tryb `collection` (z widocznym wzorcem) i `exercise` (z pamięci) to różne warunki zbierania – w analizach rozdzielamy je lub raportujemy.
7. Mysz zwraca stały nacisk (0,5) – nacisk ma sens tylko dla `pen`.

## Reguły sprawdzane poza schematem

`validate_sample()` zwraca listę problemów (pusta = poprawna próbka). Oprócz schematu sprawdza:

- zgodność `class_set_version` z `classes.json`, istnienie klas i zgodność `id` ↔ znak,
- czas niemalejący w obrębie kresek i między kreskami,
- punkty bardzo daleko poza polem pisania (ponad 50% jego rozmiaru),
- spójność `ai_marked_correct` z predykcją i zadaniem.

## Eksport zbioru

`python -m kana_ml.export` zapisuje `samples.jsonl` (pełne rekordy w formacie schematu) i `manifest.json` z wersją zbioru (`kana92-RRRRMMDD-<hash>`), filtrami, licznościami, rozkładami i sha256. Domyślny eksport treningowy zawiera tylko próbki `verified` + `usable_for_training` autorów bez wycofanej zgody; etykietą jest `review.verified_class_id`. Szczegóły: [`ml/README.md`](../ml/README.md).

Ten sam eksport (ta sama logika `kana_ml.export.build_export`, filtry po statusie, datach, urządzeniu, trybie i kodach uczestników) można pobrać jako ZIP z panelu recenzji (`/review/export`). Autorzy z wycofaną zgodą nigdy nie trafiają do eksportu z panelu, a każdy eksport jest zapisywany w historii (kto, kiedy, filtry, `dataset_version`, `sha256`). Szczegóły: [`backend/README.md`](../backend/README.md).

## Testy

```bash
python -m venv .venv
.venv/Scripts/python -m pip install -r shared/requirements.txt   # Windows
python -m pytest shared
```
