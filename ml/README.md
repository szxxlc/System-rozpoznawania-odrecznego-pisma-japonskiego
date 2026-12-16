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

Pakiet wymaga tylko `kana-shared`. Wykresy (`matplotlib`) są w dodatku `qc` (lub `dev`), a TensorFlow w dodatku `train` (`pip install -e "ml[dev,train]"`), żeby backend ich nie instalował. Testy treningu są pomijane, gdy TensorFlow nie jest zainstalowany; w CI instalowany jest `tensorflow-cpu`.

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

## Eksport zbioru danych

```bash
.venv/Scripts/python -m kana_ml.export <źródło> --out data/kana92-export [opcje]
```

Źródło: plik bazy (`.sqlite3` / `.db`), **kopia zapasowa `.db.gz`** (rozpakowywana do pliku tymczasowego), katalog z `*.json` / `*.jsonl` albo pojedynczy `.jsonl`. Przykład z kopią pobraną przez `deploy/pull-backup.ps1`:

```bash
.venv/Scripts/python -m kana_ml.export backups/momo-2026-12-02.db.gz --out data/kana92-export
```

Wynik: `samples.jsonl` (jeden pełny, zwalidowany rekord na linię; kolejność: czas utworzenia, potem `sample_id`) i `manifest.json`. Katalog z eksportem wczytuje `kana_ml.samples.load_samples()` (plik `manifest.json` jest pomijany), więc działa z `make_writer_split` i raportem `kana_ml.qc`.

- **Domyślnie to eksport treningowy:** tylko `review.status = verified` i `usable_for_training = true`. Etykietą jest `review.verified_class_id` (rekord zostaje nienaruszony; `expected_class_id` to tylko zadany znak). Próbki `unreviewed` nigdy nie trafiają do takiego eksportu.
- `--status verified,rejected,unreviewed|all` (powtarzalne lub po przecinku) wybiera statusy jawnie; próbka bez sekcji `review` liczy się jako `unreviewed`. Taki eksport ma `training_ready: false`.
- `--since` / `--until` – zakres dat `created_at` (UTC; `YYYY-MM-DD` albo czas ISO; goła data w `--until` obejmuje cały dzień), `--pointer mouse,pen,touch` – filtr urządzenia.
- `--mode collection,exercise` – filtr trybu zadania (`task.mode`); `--writer KOD[,KOD...]` (powtarzalne lub po przecinku) – tylko wskazani autorzy. Kod uczestnika to pierwsze 12 cyfr szesnastkowych `writer_id` (wielkość liter, `-` i spacje są ignorowane); nieznany lub źle sformatowany kod kończy się błędem (kod `2`). Znormalizowane kody i tryby trafiają do `filters` w manifeście. Te filtry, podobnie jak `--pointer` i `--since`/`--until`, **nie zmieniają** `training_ready` (np. do osobnego eksportu autorów train/val/test); `false` ustawiają tylko statusy inne niż domyślne i `--include-withdrawn`.
- Z bazy SQLite próbki i zgody są czytane w jednej transakcji tylko do odczytu, więc eksport jest spójny nawet podczas zapisów do bazy. Ta sama logika jest dostępna w pamięci jako `kana_ml.export.build_export(...)` → `(bajty samples.jsonl, manifest)`.
- **Zgoda:** dla źródła SQLite pomijane są próbki autorów z wycofaną zgodą (`consents.withdrawn_at`); `--include-withdrawn` je zachowuje (`training_ready: false`). Katalog i `.jsonl` nie zawierają zgód – manifest ma wtedy `consent_filter: "unavailable"` i ostrzeżenie (zgód nie zgadujemy).
- Niepoprawne rekordy nie są po cichu gubione: liczba i powody są w manifeście (`rejected`, `rejected_details`) i na stderr.
- Kody wyjścia: `0` sukces, `2` błąd (nieczytelne źródło, złe opcje, pusty wynik, niepusty `--out` bez `--force`).

Pola `manifest.json`: `dataset_version` (`kana92-RRRRMMDD-<8 znaków sha256>`), `created_at`, `source` (tylko nazwa pliku, bez ścieżki), `filters`, `label_field`, `class_set_version`, `schema_versions`, `consent_filter` (`applied` / `included_withdrawn` / `unavailable`), `counts` (próbki, autorzy, klasy zweryfikowane), `distributions` (wg klasy zweryfikowanej i zadanej, urządzenia, trybu, statusu recenzji), `excluded` (ile odfiltrowano i dlaczego), `rejected`, `sha256` pliku `samples.jsonl`, `training_ready`, `warnings`.

## Predykcja (dla backendu)

Backend korzysta wyłącznie z interfejsu w `kana_ml.inference`:

```python
from kana_ml.inference import load_predictor

predictor = load_predictor()             # wybór przez zmienną KANA_PREDICTOR, domyślnie "mock"
prediction = predictor.predict(sample)   # sample w formacie shared/sample.schema.json
record["inference"] = prediction.to_inference()
```

- `KANA_PREDICTOR=mock` – `MockPredictor`: **nie jest klasyfikatorem**, nie patrzy na kreski. Zwraca oczekiwany znak z prawdopodobieństwem 0,8, w przeciwnym razie losowy inny; wynik zależy od `sample_id` (ta sama próbka → ta sama odpowiedź). `model_version = "mock"`, więc aplikacja może to wyraźnie pokazać.
- `KANA_PREDICTOR=offline_cnn`, `online_bilstm` albo `offline_cnn,online_bilstm` + `KANA_MODEL_DIR=<katalog>` – `BundlePredictor`: wytrenowany model (CNN offline albo BiLSTM online) liczony **samym NumPy** z pliku `<katalog>/<nazwa>.npz` (bez TensorFlow, więc działa na Raspberry Pi). Używa dokładnie preprocessingu z treningu (sprawdzany odciskiem), odrzuca model wytrenowany na innej liście klas niż `classes.json`, zwraca top-3 i mierzy czas predykcji (`latency_ms`); `model_version` zapisuje się przy każdej predykcji. Bez plików modeli backend nie wystartuje.
- Kilka modeli naraz (`MultiPredictor`): pierwszy na liście jest główny i to on decyduje, czy znak uznano za poprawny; wyniki pozostałych zapisują się obok, w `inference.other_models`.
- `KANA_PREDICTOR=fusion` + `KANA_MODEL_DIR` (oba pliki) + `KANA_FUSION_WEIGHT=<w>` – `FusionPredictor`: połączenie obu modeli, `p = w · p_CNN + (1 − w) · p_BiLSTM` (domyślnie `w = 0,5`). Wynik połączony jest główny i decyduje o „poprawnie/niepoprawnie”; wyniki CNN i BiLSTM zapisują się w `inference.other_models`, więc aplikacja pokazuje, która sieć rozpoznała znak. Wagę dobiera `kana_ml.fusion` na zbiorze walidacyjnym (`app.json`).
- Plik modelu tworzy się z eksperymentu (na komputerze z TensorFlow); testy sprawdzają, że wersja NumPy daje te same prawdopodobieństwa co Keras (dla obu modeli):

  ```bash
  .venv/Scripts/python -m kana_ml.model_bundle ml/experiments/<eksperyment online> --out online_bilstm.npz
  .venv/Scripts/python -m kana_ml.model_bundle ml/experiments/<eksperyment offline> --out offline_cnn.npz
  ```

  Plik zawiera tylko wagi (bez próbek), ale jak każdy wynik treningu nie trafia do gita; na serwer kopiuje się go ręcznie, poza katalog aplikacji.
- `KANA_CLASSES_PATH` – opcjonalnie inna ścieżka do `classes.json`.

## Preprocessing online

`kana_ml.preprocessing` zamienia surową trajektorię na sekwencję cech dla modeli sekwencyjnych:

```python
from kana_ml.preprocessing import OnlineConfig, build_online_dataset

config = OnlineConfig()                        # wszystkie cechy, resampling co 0.02, max_len 256
X, mask = build_online_dataset(samples, config)  # X: (N, max_len, cechy), mask: True = prawdziwy punkt
config.fingerprint                             # np. "online-v1-1a2b3c4d" – zapisywany z eksperymentem
```

- **Mikrokreski** (przypadkowe dotknięcia rysika, krótsze niż `min_stroke_length` = 3% dłuższego boku płótna, ok. 11 px przy 360 px) są pomijane przed dalszymi krokami (`kana_ml.cleaning`); zapisane próbki się nie zmieniają. `min_stroke_length=None` wyłącza filtr. Ten sam filtr działa w rasteryzacji offline (`OfflineConfig.min_stroke_length`). W pierwszych danych prawdziwe kreski miały ≥ 20 px, a odbicia rysika < 10 px.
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

Przy kilku autorach podział można ustalić ręcznie (id autora lub jego jednoznaczny początek; nieprzypisani trafiają do treningu, w manifeście `assignment: "manual"`):

```bash
.venv/Scripts/python -m kana_ml.split <źródło> --out ml/experiments/splits/split-km3.json --label-source expected --assign 6494b1db=val ae8a26c5=test a85ca08e=test
```

- Manifest (`sample_id`, `writer_id`, etykieta, urządzenie, split + metadane: seed, proporcje, źródło etykiet, odcisk zbioru, liczności) jest **wspólny dla modeli online i offline** – ten sam `sample_id` ma ten sam split w obu.
- Domyślnie etykietą jest `review.verified_class_id` (tylko próbki zweryfikowane i oznaczone do treningu). `label_source="expected"` służy wyłącznie do wstępnych eksperymentów przed weryfikacją i jest zapisany w manifeście z ostrzeżeniem.
- Autorzy są rozdzielani tak, żeby **w każdym zbiorze byli piszący każdym urządzeniem** (mysz / rysik / dotyk – wg urządzenia, którego autor użył najczęściej); jeśli się nie da, manifest zawiera ostrzeżenie. Wszystkie urządzenia trafiają do treningu, a wyniki raportujemy także osobno dla każdego urządzenia.
- Mniej niż 3 autorów → błąd; mniej niż 2 autorów w którymś zbiorze → ostrzeżenie (wynik słabo mówi o nowych osobach).
- `--label-source verified_or_expected`: etykieta z weryfikacji, gdy próbka jest zweryfikowana, w przeciwnym razie zadany znak (gdy zweryfikowana jest tylko część danych). Odrzucone i zweryfikowane jako nieprzydatne są pomijane; manifest zapisuje, ile etykiet jest każdego rodzaju (`label_kinds`), i ostrzega o niezweryfikowanych.
- Domyślnie używane są tylko próbki z trybu zbierania (`collection`); w trybie ćwiczeń znak pisany jest z pamięci, więc zadany znak jest słabą etykietą (`--include-exercise`, by je dołączyć).
- `--same-person ID ID` – dwa id autora należące (prawdopodobnie) do jednej osoby: zawsze trafiają do tego samego zbioru i liczą się jako jedna osoba (`writers`; liczba id w `writer_ids`). Opcję można powtórzyć.

## Trening modelu online (BiLSTM)

```bash
.venv/Scripts/python -m kana_ml.train_online <źródło> --manifest <split.json> [--name online-bilstm] [--no-augment] [--ablation none|no-dt|shuffled-order] [--monitor val_loss|val_accuracy] [--patience 15] [--max-epochs 150] [--seed 42]
```

- **Ablacje** (`--ablation`): `no-dt` – bez cechy czasu między punktami, `shuffled-order` – kreski w losowej kolejności (czas przebudowany tak, by mówił tylko o tempie wewnątrz kreski). Mówią, ile modelowi online daje informacja, której obraz nie ma.
- `--monitor val_accuracy` – wczesne zatrzymanie i zmniejszanie lr według dokładności walidacyjnej zamiast straty (przy małym zbiorze strata rośnie przez nadmierną pewność, choć dokładność jeszcze się poprawia).

- **Model** (`kana_ml.online_model`): 2 warstwy dwukierunkowego LSTM po 64 jednostki, dropout 0,3, średnia po prawdziwych punktach (maska – zawartość paddingu nie wpływa na wynik), softmax na wszystkie 92 klasy.
- **Trening** (`kana_ml.train_online`): Adam (lr 0,001), batch 32, do 150 epok; wczesne zatrzymanie na stracie walidacyjnej (cierpliwość 15, powrót do najlepszych wag) i zmniejszanie lr ×0,5 po 5 epokach bez poprawy; stały seed. Zbiór testowy z manifestu **nie jest tu używany** (ewaluacja: #20).
- **Augmentacja** (`kana_ml.augment`, tylko trening, wyłączana `--no-augment`): obrót ±10°, skalowanie osi ±10%, pochylenie ±0,15, szum położenia 1% rozmiaru znaku, tempo ±20%. Kreski i kolejność punktów zostają, każde zniekształcenie ma ziarno.
- **Zapis eksperymentu** w `ml/experiments/<data-czas>-<nazwa>/` (istniejący katalog nigdy nie jest nadpisywany):
  - `config.json` – ustawienia treningu, preprocessingu (z odciskiem) i augmentacji, wersja zestawu klas, metadane manifestu i ostrzeżenia, liczby próbek i autorów,
  - `history.json` – strata, dokładność i lr w kolejnych epokach,
  - `summary.json` – **czas treningu**, liczba epok, najlepsza epoka, wynik walidacyjny, liczba parametrów, wersje bibliotek i sprzęt,
  - `model.keras` – model z najlepszej epoki.

## Trening modelu offline (CNN)

```bash
.venv/Scripts/python -m kana_ml.train_offline <źródło> --manifest <split.json> [--name offline-cnn] [--no-augment] [--monitor val_loss|val_accuracy] [--patience 15] [--max-epochs 150] [--seed 42]
```

- **Model** (`kana_ml.offline_model`): CNN z pracy inżynierskiej (bloki konwolucja 3×3 + ReLU → max-pooling 2×2 → dropout) przeskalowany do obrazów 64×64: 4 bloki po 32, 64, 128, 256 filtrów (padding `same`, żeby cienkie linie przy krawędzi nie znikały), dropout 0,3 po bloku i 0,5 przed klasyfikatorem, softmax na 92 klasy.
- **Ten sam trening co online** (`kana_ml.training`): optymalizator, wczesne zatrzymanie, harmonogram lr, ziarno i zapis eksperymentu są wspólne.
- **Ta sama augmentacja:** trajektoria jest zniekształcana przez `augment_sample` (te same ziarna co w modelu online) i dopiero potem rasteryzowana, więc oba modele widzą identycznie zniekształcone znaki i różnią się tylko reprezentacją wejścia.

## Całe badanie jedną komendą

`kana_ml.pipeline` robi podział, trenuje model online i offline dla kilku ziaren losowania oraz ablacje online, ocenia każdy model na zbiorze testowym i tworzy porównanie:

```bash
.venv/Scripts/python -X utf8 -m kana_ml.pipeline <źródło> --name km4 --label-source verified_or_expected --assign <id>=val <id>=test ... [--same-person <id> <id>] [--seeds 1 2 3] [--ablations no-dt shuffled-order] [--ablation-seeds 1 2 3]
```

- Domyślnie: 3 ziarna, ablacje `no-dt` i `shuffled-order`, augmentacja, `--monitor val_accuracy`, `--patience 25`. Najpierw trenowana jest para główna (online + offline) dla wszystkich ziaren, potem ablacje.
- Wynik w `ml/experiments/<data-czas>-<nazwa>/`: `pipeline.json` (ustawienia), `split.json`, `runs/` (eksperymenty z `evaluation-test/`), `comparison/`.
- Przerwane badanie: `--resume ml/experiments/<badanie>` – gotowe treningi zostają, przerwany jest odkładany (`*.failed-N`) i powtarzany.
- Samo porównanie gotowych eksperymentów: `python -m kana_ml.compare <eksperyment> ... --out <katalog>`. Wymaga, by wszystkie były ocenione na tych samych próbkach (ten sam manifest). Zapisuje:
  - `variants.csv`, `tabela-porownanie.tex` – top-1 (średnia ± odchylenie po ziarnach), top-5, macro-F1, czas treningu i predykcji, liczba parametrów,
  - `by_device.csv`, `tabela-urzadzenia.tex` – dokładność według urządzenia,
  - `pairs.csv`, `tabela-pary.tex` – jak często model online i offline mylą podobnie wyglądające pary (np. へ/ヘ, シ/ツ, ソ/ン),
  - `mcnemar.csv`, `tabela-mcnemar.tex` – test McNemara (dokładny) online vs offline na tych samych próbkach, osobno dla każdego ziarna,
  - rysunki bez tytułów i `PODPISY.md` z blokami `figure` w LaTeX.

### Fuzja modeli

`kana_ml.fusion` łączy model offline i online z tego samego ziarna (średnia ważona prawdopodobieństw) i ocenia połączenie na zbiorze testowym:

```bash
.venv/Scripts/python -X utf8 -m kana_ml.fusion ml/experiments/<badanie> <źródło> [--out <katalog>]
```

- Wagę CNN `w` (siatka 0, 0,05, …, 1) wybiera najmniejsza strata logarytmiczna na **zbiorze walidacyjnym**; zbiór testowy służy tylko do oceny.
- Wynik w `<badanie>/fusion/`: `seeds.csv` (waga, dokładność na walidacji i teście, McNemar fuzja vs CNN), `variants.csv` i `tabela-fuzja.tex` (CNN, BiLSTM, fuzja, fuzja z wagą 0,5 i górna granica: odsetek próbek, które rozpoznał choć jeden model), `pairs.csv` (pary podobnych znaków), `app.json` (waga dla pary modeli wyeksportowanej do aplikacji: najlepsze na walidacji) oraz `probabilities.npz`.

## Ewaluacja

`kana_ml.evaluate` to wspólna ewaluacja wszystkich modeli. Metryki liczone są z etykiet i prawdopodobieństw (`compute_metrics`), więc modele online i offline oceniane są tym samym kodem. Zapisany eksperyment ocenia się na wybranym zbiorze z manifestu:

```bash
.venv/Scripts/python -m kana_ml.evaluate ml/experiments/<eksperyment> <źródło> [--split test] [--manifest split.json] [--no-figures]
```

- **Metryki:** accuracy z 95% przedziałem ufności (Wilson), top-5, macro precision / recall / F1 (średnia po klasach obecnych w zbiorze), precision / recall / F1 dla każdej klasy, macierz pomyłek, najczęstsze pomyłki i liczba pomyłek między hiraganą a katakaną.
- **Podział wyników:** osobno dla hiragany i katakany, dla każdego urządzenia (`pointer_type`) i dla każdego autora (początek pseudonimowego id).
- **Czas predykcji:** preprocessing + model dla jednej próbki naraz, jak w aplikacji (mediana i p95 ze 100 próbek, po rozgrzewce). **Rozmiar modelu:** liczba parametrów i rozmiar pliku.
- **Ograniczenia** zapisane jawnie: liczba ocenianych próbek, autorów i klas, liczba próbek i autorów w treningu, urządzenia, ostrzeżenia z manifestu (np. etykiety niezweryfikowane).
- **Wyniki** trafiają do `<eksperyment>/evaluation-<split>/` (nigdy nie są nadpisywane): `metrics.json`, `per_class.csv`, `confusion.csv`, `predictions.csv` oraz, z matplotlib, `confusion.png` i `examples.png` (poprawne i błędne rozpoznania).
- Rysunki **nie mają tytułów**: podpisy dopisuje się w raporcie (LaTeX). Krzywe uczenia: `kana_ml.plotting.plot_learning_curves`.
- Zbiór testowy służy wyłącznie do końcowej oceny, nie do wyboru modelu ani hiperparametrów.

## Wyniki

Wyniki eksperymentów trafiają do `ml/experiments/<id>/` (wykluczone z gita – zostaje tylko konfiguracja i podsumowanie w `docs/`).
