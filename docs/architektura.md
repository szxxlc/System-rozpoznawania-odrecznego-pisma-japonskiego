# Architektura systemu i przepływ próbki

Diagramy przedstawiają architekturę docelową systemu rozpoznawania podstawowych znaków hiragany i katakany (92 klasy).

## 1. Architektura systemu

```mermaid
flowchart TD
    U[Użytkownik] --> F
    R[Recenzent] --> F
    subgraph APP[Aplikacja internetowa]
        F["Frontend – React + Vite<br/>Zbieranie danych, ćwiczenie, panel recenzji"] <-->|REST API / JSON| B["Backend – FastAPI<br/>Walidacja, zapis, predykcja, recenzja"]
        B <--> DB[(SQLite)]
        B <-->|Predykcja| P["Adapter predykcji kana_ml<br/>Model online"]
    end
    S["shared – klasy i kontrakt danych"] -.-> F
    S -.-> B
    S -.-> Q
    subgraph ML[Lokalne środowisko ML]
        Q[Wczytanie i kontrola jakości] --> D["Wspólny podział po autorach<br/>train / val / test"]
        D --> O[Preprocessing online]
        D --> I[Rasteryzacja offline]
        O --> L[Trening i ewaluacja LSTM / BiLSTM]
        I --> C[Trening i ewaluacja CNN]
        L --> W[Porównanie wyników]
        C --> W
    end
    DB -->|Kopia danych| Q
    L -->|Wytrenowany model online| P
```

[PNG](diagrams/architektura-systemu.png) · [SVG](diagrams/architektura-systemu.svg)

Frontend udostępnia tryby `collection` (z wzorcem) i `exercise` (z pamięci) oraz panel recenzji. Backend obsługuje zgody, walidację, zapis próbek, predykcję i decyzje użytkowników oraz recenzentów. Wspólny moduł `shared` definiuje klasy i kontrakt danych.

Trening i ewaluacja odbywają się lokalnie, niezależnie od serwera aplikacji, na kopii danych. Obie reprezentacje powstają z tych samych trajektorii. Wspólny manifest podziału według autorów zapewnia identyczny przydział próbek do zbiorów treningowego, walidacyjnego i testowego dla obu modeli. Docelowo model online jest udostępniany backendowi przez adapter `kana_ml.inference`; model offline służy do porównania wyników.

## 2. Przepływ pojedynczej próbki

```mermaid
flowchart TD
    A[Zgoda i identyfikacja uczestnika] --> B["Zadany znak – collection lub exercise"]
    B --> C["Pisanie znaku i zapis trajektorii"]
    C --> D{Poprawna próbka i aktywna zgoda?}
    D -->|Nie| E["Błąd – brak zapisu nowej próbki"]
    D -->|Tak| F[Zapis surowej próbki w SQLite]
    F --> G[Predykcja AI]
    G --> H{Predykcja udana?}
    H -->|Nie| I["Błąd – próbka pozostaje w bazie<br/>Można ponowić predykcję"]
    H -->|Tak| J[Zapis predykcji i wyświetlenie oceny AI]
    J --> K["Użytkownik akceptuje lub zmienia ocenę"]
    K --> L[Zapis samooceny użytkownika]
    F --> M["Niezależna recenzja zapisanej próbki"]
    M --> N{Zweryfikowana i dopuszczona do treningu?}
    N -->|Nie| O[Poza docelowym zbiorem treningowym]
    N -->|Tak| P[Zweryfikowana etykieta i kwalifikacja do treningu]
    P --> Q[Kontrola jakości i przygotowanie danych ML]
```

[PNG](diagrams/przeplyw-probki.png) · [SVG](diagrams/przeplyw-probki.svg)

Surowa próbka jest zapisywana przed predykcją. Błąd predyktora nie usuwa próbki. Recenzja może odbyć się niezależnie od predykcji i samooceny użytkownika; nie zmienia zapisanej trajektorii, predykcji ani samooceny. Do docelowego zbioru treningowego kwalifikują się próbki ze statusem `verified` i `usable_for_training = true`, po kontroli jakości. Decyzje recenzentów mają zachowaną historię.

## 3. Rozróżnienie danych i ocen

| Informacja | Pole | Źródło |
|---|---|---|
| Zadany znak | `task.expected_class_id` | Frontend |
| Surowa trajektoria | `strokes` | Użytkownik, rejestrowana przez frontend |
| Rozpoznany znak | `inference.predicted_class_id` | Model AI |
| Ocena AI | `feedback.ai_marked_correct` | Backend, porównanie predykcji z zadanym znakiem |
| Końcowa samoocena | `feedback.user_final_marked_correct` | Użytkownik |
| Zweryfikowany znak | `review.verified_class_id` | Recenzent |
| Status i dopuszczenie do treningu | `review.status`, `review.usable_for_training` | Recenzent |

Zadany znak, predykcja i samoocena nie zastępują zweryfikowanej etykiety treningowej.

## 4. Stan implementacji (KM III)

Na podstawie kodu z 1 grudnia 2026 r. dostępne są frontend, backend, zapis zgód i próbek, panel recenzji oraz narzędzia kontroli jakości, preprocessingu, rasteryzacji i podziału danych. Backend korzysta obecnie z predyktora `mock`, który nie klasyfikuje trajektorii. Trening właściwych modeli i podłączenie wytrenowanego modelu online są elementami docelowymi.

Wstępne eksperymenty mogą korzystać z zadanych etykiet (`label_source="expected"`), przed niezależną weryfikacją. Jest to osobny wariant eksperymentalny, a nie docelowy proces kwalifikowania próbek.

Szczegóły: [kontrakt danych](kontrakt-danych.md), [backend](../backend/README.md), [moduł ML](../ml/README.md), [wdrożenie](wdrozenie.md).
