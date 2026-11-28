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
.venv/Scripts/python -m pip install -e "ml[dev]"   # Windows; na Linux/macOS: .venv/bin/python
.venv/Scripts/python -m pytest ml
```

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

## Wyniki

Wyniki eksperymentów trafiają do `ml/experiments/<id>/` (wykluczone z gita – zostaje tylko konfiguracja i podsumowanie w `docs/`).
