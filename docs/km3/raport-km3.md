# Raport KM III – wstępna implementacja i wyniki

Stan: 9.12.2026. Projekt MOMO obejmuje rozpoznawanie 92 podstawowych znaków kana, ćwiczenie pisania i pozyskiwanie danych do porównania rozpoznawania online i offline.

## Architektura i aplikacja

![Architektura docelowa](../diagrams/architektura-systemu.png)

Frontend React/Vite/TypeScript komunikuje się z FastAPI, który waliduje i zapisuje próbki w SQLite. Wspólny kontrakt `shared` definiuje klasy i schemat. Lokalny moduł ML przygotowuje obie reprezentacje tych samych trajektorii i wspólny podział po autorach. Docelowo model online będzie podłączony do API, natomiast CNN pozwoli na porównanie z podejściem offline.

![Przepływ próbki](../diagrams/przeplyw-probki.png)

Po zaakceptowaniu zgody uczestnik otrzymuje kod. W ćwiczeniu (`/write`) pisze z pamięci i po zapisie otrzymuje wynik atrapy predyktora, który może zaakceptować lub zmienić. W zbieraniu (`/collect`) widzi wzorzec i kolejność kresek; zapis przechodzi od razu do następnego znaku bez predykcji. Recenzja jest niezależna od obu trybów, a panel obsługuje także eksport. Zadany znak, predykcja, samoocena i zweryfikowana etykieta są oddzielnymi informacjami. Diagram przepływu przedstawia wariant docelowy; ścieżka predykcji dotyczy ćwiczenia. Aktualna zgoda ma wersję 3; zrzuty ekranu wykonano wcześniej na danych testowych.

| Ćwiczenie | Zbieranie danych |
|---|---|
| ![Ćwiczenie](02-cwiczenie.png) | ![Zbieranie danych](03-zbieranie-danych.png) |

| Wynik testowy | Zmiana oceny |
|---|---|
| ![Wynik](04-wynik-ai-poprawnie.png) | ![Zmiana oceny](05-wynik-zmiana-oceny-po.png) |

| Panel – lista | Panel – szczegóły |
|---|---|
| ![Lista](07-panel-recenzji-lista.png) | ![Szczegóły](08-panel-recenzji-szczegoly.png) |

Dodatkowe zrzuty: [zgoda](01-zgoda.png), [widok mobilny](06-telefon-zbieranie.png), [akceptacja](04-wynik-akceptacja-po.png), [niepoprawny wynik](05-wynik-ai-niepoprawnie.png).

Aplikację wdrożono na Raspberry Pi jako usługę systemd. FastAPI serwuje zbudowany frontend, a dostęp HTTPS zapewnia Cloudflare Tunnel. Szczegóły znajdują się w [dokumentacji wdrożenia](../wdrozenie.md).

## Kontrakt danych i reprezentacja offline

Zestaw `kana92-v1` zawiera 46 znaków hiragany i 46 katakany. Schemat 1.1.0 opisuje metadane próbki i urządzenia, zadanie i trajektorię: uporządkowane kreski z punktami `x,y,t,p` (nacisk opcjonalny). Surowa trajektoria nie jest normalizowana przy zapisie. Rasteryzator generuje obrazy 64 × 64 px w skali szarości, białe znaki na czarnym tle z linią o stałej grubości. Nie zachowuje czasu, nacisku ani kolejności kresek. Obie reprezentacje korzystają z identycznego podziału danych.

Szczegóły: [architektura](../architektura.md), [kontrakt](../kontrakt-danych.md), [backend](../../backend/README.md), [ML](../../ml/README.md).

## Eksperymenty i wyniki AI

### 1. Zebrane dane

- **Sposób zbierania:** aplikacja MOMO w trybie „Zbieranie danych”. Osoba pisząca widzi wzorzec znaku i diagram kolejności kresek, a aplikacja podaje znaki w losowej kolejności bez powtórzeń w ramach rundy. Każda osoba wyraziła zgodę (wersja 3) i otrzymała pseudonimowy identyfikator. Dane z 6–9.12.2026.
- **Do wstępnych eksperymentów** wybrano tylko próbki pisane rysikiem. Próbki z myszy i z dotyku (184) pochodziły wyłącznie od jednej osoby, więc nie pozwalały porównać urządzeń między osobami.

| | Wartość |
|---|---|
| Próbki (rysik) | 2390 |
| Autorzy | 4 (praworęczni; 1 osoba początkująca w japońskim, 3 bez znajomości) |
| Klasy | 92 (46 hiragana + 46 katakana), po 25–26 próbek na znak |
| Hiragana / katakana | 1196 / 1194 |
| Typowa próbka | 2 kreski, ok. 200 punktów, ok. 1,4 s pisania (95% próbek do 5,4 s) |
| Próbki bez użycia „Wyczyść” | 69% |

**Kontrola jakości:**
- Pustych próbek nie było.
- W ok. 35 próbkach (głównie od jednej osoby) wystąpiły przypadkowe **mikrokreski**: dotknięcia rysika krótsze niż 10 px przy przyłożeniu go do ekranu. Prawdziwe kreski miały zawsze co najmniej 20 px.
- Mikrokreski są usuwane w preprocessingu (próg: 3% boku pola pisania). Zapisane dane się nie zmieniają.

### 2. Podział danych i model

**Podział po autorach** (każda osoba w dokładnie jednym zbiorze, więc test mierzy rozpoznawanie pisma osób, których model nie widział):

| Zbiór | Autorzy | Próbki | Udział |
|---|---|---|---|
| Treningowy | 1 (autor A) | 1656 (18 na znak) | 69% |
| Walidacyjny | 1 (autor B) | 274 (3 na znak) | 11,5% |
| Testowy | 2 (autorzy C, D) | 460 (5 na znak łącznie) | 19% |

**Etykiety:** próbki nie są jeszcze zweryfikowane w panelu recenzji, więc etykietą jest znak, o który prosiła aplikacja.

**Preprocessing online:**
- usunięcie mikrokresek,
- normalizacja położenia i wielkości (wyśrodkowanie, dłuższy bok = 1),
- równomierne próbkowanie wzdłuż każdej kreski (krok 0,02),
- 7 cech na punkt: `x`, `y`, `dx`, `dy`, `dt`, początek kreski, koniec kreski,
- sekwencja do 256 punktów; uzupełnienie (padding) jest oznaczone maską, więc model go ignoruje.

**Model:**
- 2 warstwy dwukierunkowego LSTM (BiLSTM, po 64 jednostki), dropout 0,3,
- uśrednienie po prawdziwych punktach,
- warstwa softmax na 92 klasy,
- **147 548 parametrów**.

**Trening:**
- Keras (TensorFlow 2.20), optymalizator Adam (lr 0,001), batch 32, do 150 epok,
- wczesne zatrzymanie na stracie walidacyjnej (cierpliwość 15 epok, przywrócenie najlepszych wag), zmniejszanie lr ×0,5 po 5 epokach bez poprawy,
- stały seed 42,
- CPU laptopa, bez GPU.

**Augmentacja** (tylko zbiór treningowy, losowana na nowo w każdej epoce):
- obrót ±10°,
- skalowanie ±10% osobno w osi x i y,
- pochylenie ±0,15,
- szum położenia punktów 1% rozmiaru znaku,
- zmiana tempa pisania ±20%.

### 3. Wyniki

Top-1 oznacza, że poprawny znak był pierwszą odpowiedzią modelu. Top-5 oznacza, że był wśród pięciu najbardziej prawdopodobnych. Losowe zgadywanie daje ok. 1% (1/92).

Wszystkie liczby pochodzą ze wspólnego modułu ewaluacji `kana_ml.evaluate` (#20). Wyniki źródłowe przekazano w paczce eksperymentalnej KM III. Przedział ufności 95% policzono metodą Wilsona.

| Wariant | Test top-1 (95% CI) | Test top-5 | Macro-precision | Macro-recall | Macro-F1 | Walidacja top-1 |
|---|---|---|---|---|---|---|
| BiLSTM bez augmentacji | **52,8%** (48,3–57,3%) | 87,4% | 0,55 | 0,53 | 0,50 | 27,4% |
| BiLSTM z augmentacją | 28,7% (24,8–33,0%) | 71,3% | 0,29 | 0,29 | 0,25 | 31,4% |

Koszt modelu (oba warianty mają tę samą architekturę):

| Wariant | Czas treningu | Epoki (najlepsza) | Parametry | Rozmiar pliku | Czas predykcji 1 próbki |
|---|---|---|---|---|---|
| bez augmentacji | 276 s | 33 (18) | 147 548 | 1,8 MB | 29 ms (p95: 32 ms) |
| z augmentacją | 306 s | 31 (16) | 147 548 | 1,8 MB | 31 ms |

Trening i predykcja liczone były na CPU laptopa. Czas predykcji obejmuje preprocessing i model dla jednej próbki naraz, tak jak w aplikacji.

Szczegóły na teście:

| Wariant | Hiragana | Katakana | Autor C | Autor D |
|---|---|---|---|---|
| bez augmentacji | 52,6% | 53,0% | 56,5% | 50,4% |
| z augmentacją | 25,2% | 32,2% | 29,3% | 28,3% |

Wszystkie próbki są pisane rysikiem, więc podział wyników na urządzenia nie ma jeszcze sensu. Moduł ewaluacji liczy go automatycznie, gdy w danych pojawi się mysz lub dotyk.

**Wyniki per znak** (bez augmentacji, tabela wyników per klasa z materiałów eksperymentalnych): 5 próbek testowych na znak to bardzo mało, więc są to tylko wskazówki.
- 11 znaków nie zostało rozpoznanych ani razu (F1 = 0): い, て, ね, は, ほ, ま, ろ, キ, ケ, マ, モ.
- Najlepiej rozpoznawane (F1 ≥ 0,9): ふ, ヌ, ヒ (F1 = 1), ゆ, ス, ノ.

Rysunek: [krzywe uczenia](krzywe-uczenia.png).

### 4. Interpretacja

- **Model uczy się rozpoznawać znaki nowych osób.** Bez augmentacji co drugi znak od osób spoza treningu jest rozpoznany poprawnie, a w 87% przypadków poprawny znak jest w pierwszej piątce. To wynik ok. 50 razy lepszy od losowego, mimo że model widział pismo tylko jednej osoby.
- **Wyniki są niestabilne i nie pozwalają jeszcze rozstrzygnąć, czy augmentacja pomaga. Wariant bez augmentacji wskazano na podstawie testu, a nie walidacji, więc nie jest to niezależny wybór modelu końcowego.** Na walidacji lepszy był wariant z augmentacją, na teście wyraźnie gorszy. Przy jednym autorze w walidacji wybór najlepszej epoki i najlepszego wariantu zależy od stylu jednej osoby.
- **Model bez augmentacji zapamiętał zbiór treningowy:** 97% trafień na nim wobec ok. 27–53% na nowych osobach.
- **Model z augmentacją jest niedouczony.** Zatrzymał się przy 70% trafień na treningu, a dokładność walidacyjna jeszcze rosła (39% w ostatniej epoce). Wczesne zatrzymanie patrzyło na stratę walidacyjną, która przy jednej osobie mocno skacze, i przywróciło wagi z 16. epoki.

### 5. Typowe pomyłki

Rysunki: [macierz pomyłek](macierz-pomylek-test.png) i [przykłady](przyklady-test.png).

1. **Pary hiragana–katakana o podobnym kształcie:** へ→ヘ, ヤ→や, せ→セ. Te znaki różnią się głównie proporcjami i drobnymi szczegółami. Pomyłki „przez granicę” między hiraganą a katakaną to 78 z 217 błędów modelu bez augmentacji.
2. **Znaki o podobnej budowie:** ね→れ, ほ→に, は→に, よ→え, わ→れ (w obrębie jednego pisma), a także シ→ひ (między alfabetami). Często mają wspólny pierwszy element lub podobny układ kresek, a różnią się zakończeniem.
3. **Pomyłki wynikające ze stylu jednej osoby w treningu:** np. ン→シ, マ→つ. Model nauczył się kształtów jednej autorki, a nowe osoby piszą inaczej (proporcje, nachylenie, długość kresek).

### 6. Ograniczenia

- Tylko 4 autorów; trening na jednej osobie, walidacja na jednej, test na dwóch. Wyniki mają szerokie przedziały ufności i duży rozrzut między wariantami.
- Etykiety niezweryfikowane: przyjęto znak zadany przez aplikację. Weryfikacja w panelu recenzji jest zaplanowana na KM IV.
- Tylko rysik; brak porównania urządzeń (mysz, dotyk).
- Po jednym uruchomieniu na wariant (jeden seed). Nie znamy rozrzutu wyników między uruchomieniami.
- Aplikacja nadal używa atrapy predyktora; wytrenowany model nie jest jeszcze podłączony do API.

### 7. Plan na KM IV

1. **Więcej danych:** zbieranie od większej liczby różnorodnych osób, także w wersji angielskiej aplikacji (#78), oraz weryfikacja próbek w panelu (#28).
2. **Lepszy trening**, niezależnie od ilości danych:
   - wczesne zatrzymanie z większą cierpliwością lub na podstawie dokładności walidacyjnej (augmentacja wymaga dłuższego treningu),
   - kilka seedów na wariant i raport średniej z rozrzutem,
   - dobór siły augmentacji,
   - wpływ filtra mikrokresek jako osobny eksperyment.
3. **Ocena tym samym modułem ewaluacji** (gotowy już na KM III) dla wszystkich modeli, także osobno dla myszy, rysika i dotyku, gdy będą dane z tych urządzeń od różnych osób.
4. **Model offline CNN** na obrazach z tych samych próbek (#29) i porównanie online vs offline (#30). Rasteryzator już istnieje.
5. **Podłączenie modelu do aplikacji** zamiast atrapy (#27).


![Krzywe uczenia](krzywe-uczenia.png)

![Macierz pomyłek](macierz-pomylek-test.png)

![Przykłady rozpoznań](przyklady-test.png)
