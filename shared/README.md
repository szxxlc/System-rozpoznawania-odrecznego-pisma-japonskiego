# shared

Wspólne kontrakty używane przez frontend, backend i część AI – jedno źródło prawdy:

- `classes.json` – zestaw klas `kana92-v1` (92 kana, stałe identyfikatory),
- `sample.schema.json` – schemat zapisywanej próbki (JSON Schema),
- `sample_validation.py` – walidacja próbki (schemat + reguły dodatkowe), do użycia w backendzie i `ml/`,
- `examples/` – przykładowe próbki poprawne i niepoprawne,
- `tests/` – testy kontraktu (`python -m pytest shared`).

Katalog jest instalowalny jako pakiet `kana-shared` (tryb edytowalny, bo moduł czyta pliki JSON leżące obok siebie) i tak używa go backend.

Opis pól i zasad: [docs/kontrakt-danych.md](../docs/kontrakt-danych.md).

Zmiana któregoś z tych plików wymaga podniesienia wersji i sprawdzenia wszystkich trzech części. Schemat próbki akceptuje wszystkie dotychczasowe `schema_version` (najnowsza jest ostatnia w `enum`), żeby zapisane próbki nadal przechodziły walidację; historia wersji: [docs/kontrakt-danych.md](../docs/kontrakt-danych.md).
