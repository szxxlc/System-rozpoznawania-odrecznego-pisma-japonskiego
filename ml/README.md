# ml

Część AI (Python, TensorFlow/Keras):

- wczytywanie i walidacja próbek, wizualizacja trajektorii,
- preprocessing online (sekwencje punktów) i rasteryzacja offline (obrazy z tych samych trajektorii),
- podział danych po autorach (train/val/test) zapisany jako manifest,
- trening i ewaluacja modeli (online: LSTM/BiLSTM, offline: CNN),
- adapter predykcji używany przez backend.

Wyniki eksperymentów trafiają do `ml/experiments/<id>/` (wykluczone z gita – zostaje tylko konfiguracja i podsumowanie w `docs/`).
