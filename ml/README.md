# ml

Część AI (Python, TensorFlow/Keras):

- wczytywanie i walidacja próbek, wizualizacja trajektorii,
- preprocessing online (sekwencje punktów) i rasteryzacja offline (obrazy z tych samych trajektorii),
- podział danych po autorach (train/val/test) zapisany jako manifest,
- trening i ewaluacja modeli (online: LSTM/BiLSTM, offline: CNN),
- adapter predykcji używany przez backend.

## Instalacja

```bash
python -m venv .venv                      # w katalogu głównym repo
.venv/Scripts/python -m pip install -e shared -e "ml[dev]"   # Windows; na Linux/macOS: .venv/bin/python
.venv/Scripts/python -m pytest ml
```

Pakiet wymaga tylko `kana-shared`. Wykresy (`matplotlib`) są w dodatku `qc` (lub `dev`), żeby backend ich nie instalował.

## Kontrola jakości danych

```bash
.venv/Scripts/python -m kana_ml.qc <źródło> [--out qc-report] [--n 24]
```

Źródło: plik bazy backendu (`kana.sqlite3`, otwierany tylko do odczytu), katalog z wyeksportowanymi próbkami `*.json` / `*.jsonl` albo pojedynczy plik. Raport:

- liczba próbek poprawnych i **odrzuconych z powodem** (walidacja z `shared/`, duplikaty `sample_id`),
- podsumowanie: liczba autorów, pokrycie klas (brakujące znaki), autorzy na klasę, urządzenia, tryby zbierania, status weryfikacji,
- **próbki podejrzane** (do ręcznego obejrzenia, nie są usuwane): mało punktów, bardzo mały rysunek, dużo kresek, długi czas pisania, rzadkie próbkowanie,
- `qc-report/samples.png` – losowe trajektorie z numerami kresek i strzałkami kierunku; podejrzane mają czerwony tytuł.

W kodzie: `kana_ml.samples.load_samples()`, `kana_ml.quality.dataset_summary()` / `find_suspicious()`, `kana_ml.plotting.save_sample_grid()`.

## Predykcja (dla backendu)

Backend korzysta wyłącznie z interfejsu w `kana_ml.inference`:

```python
from kana_ml.inference import load_predictor

predictor = load_predictor()             # wybór przez zmienną KANA_PREDICTOR, domyślnie "mock"
prediction = predictor.predict(sample)   # sample w formacie shared/sample.schema.json
record["inference"] = prediction.to_inference()
```

- `KANA_PREDICTOR=mock` – `MockPredictor`: **nie jest klasyfikatorem**, nie patrzy na kreski. Zwraca oczekiwany znak z prawdopodobieństwem 0,8, w przeciwnym razie losowy inny; wynik zależy od `sample_id` (ta sama próbka → ta sama odpowiedź). `model_version = "mock"`, więc aplikacja może to wyraźnie pokazać.
- Prawdziwy model online zastąpi mocka w zadaniu #27 – bez zmian po stronie backendu.
- `KANA_CLASSES_PATH` – opcjonalnie inna ścieżka do `classes.json`.

## Preprocessing online

`kana_ml.preprocessing` zamienia surową trajektorię na sekwencję cech dla modeli sekwencyjnych:

```python
from kana_ml.preprocessing import OnlineConfig, build_online_dataset

config = OnlineConfig()                        # wszystkie cechy, resampling co 0.02, max_len 256
X, mask = build_online_dataset(samples, config)  # X: (N, max_len, cechy), mask: True = prawdziwy punkt
config.fingerprint                             # np. "online-v1-1a2b3c4d" – zapisywany z eksperymentem
```

- Normalizacja: środek prostokąta otaczającego w (0, 0), dłuższy bok = 1 (proporcje zachowane).
- Resampling (opcjonalny) w równych odstępach drogi **wewnątrz kresek** – kreski nigdy nie są łączone.
- Cechy na punkt: `x`, `y`, `dx`, `dy` (na początku kreski: skok pióra), `dt` (s), `pen_start`, `pen_end`.
- Ablacje: wybór cech (`features=("x", "y")` – bez czasu i granic kresek), `stroke_order="shuffled"` (ukrywa kolejność kresek), `stroke_direction="random"` (ukrywa kierunek).
- Padding jest oznaczony **maską**, nie zerami – zera w prawdziwych punktach (np. `dx = 0`) nie są mylone z paddingiem.
- Ta sama konfiguracja musi być użyta przy treningu i predykcji.

## Rasteryzacja offline

`kana_ml.rasterize` tworzy z **tej samej trajektorii** obraz dla modeli obrazowych:

```python
from kana_ml.rasterize import OfflineConfig, build_offline_dataset, rasterize, save_png

config = OfflineConfig()                         # 64×64, linia 2 px, margines 4 px
images = build_offline_dataset(samples, config)  # (N, 64, 64, 1), float32 0–1
save_png(rasterize(sample), "podglad.png")       # tylko do podglądu / raportu (dodatek qc)
config.fingerprint                               # np. "offline-v1-1a2b3c4d"
```

- Biały znak (1) na czarnym tle (0), odcienie szarości (wygładzanie krawędzi), obrazy liczone w pamięci – zawsze zgodne z wersją rasteryzatora.
- Znak wyśrodkowany, dłuższy bok skalowany do `size - 2·margin`, proporcje zachowane – położenie i wielkość znaku w polu pisania nie mają znaczenia.
- **Stała grubość linii**: obraz nie zawiera nacisku, czasu, kolejności ani kierunku kresek – porównanie online vs offline izoluje dokładnie informację z trajektorii.
- Kreski nie są łączone; pojedynczy punkt rysowany jest jako kropka.
- Wynik deterministyczny; ok. 2–3 ms na typową próbkę.

## Podział danych po autorach

`kana_ml.split` tworzy podział train/val/test, w którym każdy autor jest w dokładnie jednym zbiorze:

```python
from kana_ml.split import Manifest, make_writer_split

manifest = make_writer_split(samples, seed=42)                 # tylko próbki zweryfikowane
manifest = make_writer_split(samples, label_source="expected")  # wstępnie: etykieta = zadany znak
manifest.warnings                                              # np. za mało autorów w zbiorze testowym
manifest.save("ml/experiments/splits/split-2026-12-01.json")
```

- Manifest (`sample_id`, `writer_id`, etykieta, urządzenie, split + metadane: seed, proporcje, źródło etykiet, odcisk zbioru, liczności) jest **wspólny dla modeli online i offline** – ten sam `sample_id` ma ten sam split w obu.
- Domyślnie etykietą jest `review.verified_class_id` (tylko próbki zweryfikowane i oznaczone do treningu). `label_source="expected"` służy wyłącznie do wstępnych eksperymentów przed weryfikacją i jest zapisany w manifeście z ostrzeżeniem.
- Autorzy są rozdzielani tak, żeby **w każdym zbiorze byli piszący każdym urządzeniem** (mysz / rysik / dotyk – wg urządzenia, którego autor użył najczęściej); jeśli się nie da, manifest zawiera ostrzeżenie. Wszystkie urządzenia trafiają do treningu, a wyniki raportujemy także osobno dla każdego urządzenia.
- Mniej niż 3 autorów → błąd; mniej niż 2 autorów w którymś zbiorze → ostrzeżenie (wynik słabo mówi o nowych osobach).

## Wyniki

Wyniki eksperymentów trafiają do `ml/experiments/<id>/` (wykluczone z gita – zostaje tylko konfiguracja i podsumowanie w `docs/`).
