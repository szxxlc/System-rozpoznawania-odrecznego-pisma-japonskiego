# Raport KM IV – porównanie rozpoznawania online i offline

Stan: 16.12.2026. Projekt MOMO rozpoznaje 92 podstawowe znaki kana (46 hiragana i 46 katakana). Ten etap odpowiada na pytanie, które podejście lepiej rozpoznaje pismo nowych osób: model **online**, czytający trajektorię pisaka (BiLSTM), czy model **offline**, czytający obraz znaku (CNN). Oba modele uczą się i są oceniane na **tych samych próbkach** i przy **tym samym podziale po autorach**.

<!-- TODO (Mateusz, #31): architektura i aplikacja po KM III (co się zmieniło), obieg danych i Human-in-the-Loop (zapis, ocena użytkownika, weryfikacja), prywatność i zasady wykorzystania próbek, instrukcja uruchomienia całości (README). -->

## Eksperymenty i wyniki AI

### 1. Dane

- **Zbieranie:** aplikacja MOMO w trybie „Zbieranie danych”, 3–15.12.2026. Osoba pisząca widzi wzorzec znaku i diagram kolejności kresek. Każda osoba wyraziła zgodę i ma pseudonimowy identyfikator.
- **Weryfikacja:** każdą próbkę przejrzano ręcznie w panelu recenzji. Kryteria i statystyki opisuje [weryfikacja-probek.md](../weryfikacja-probek.md). Z 4338 próbek odrzucono 386 (8,9%), w tym 109 za złą kolejność lub kierunek kresek. 6 próbek oznaczono jako inny znak niż zadany.
- **Etykiety:** zweryfikowana etykieta z panelu, a nie znak zadany przez aplikację (jak było w KM III).

| | Wartość |
|---|---|
| Próbki użyte w eksperymentach | 3951 |
| Autorzy | 17 osób (19 identyfikatorów; 2 osoby pisały pod dwoma) |
| Klasy | 92 |
| Urządzenia | rysik 2556, dotyk 1047, mysz 348 |

### 2. Podział po autorach

Każda osoba trafia do dokładnie jednego zbioru, więc test mierzy rozpoznawanie pisma osób, których model nie widział. Identyfikatory należące do tej samej osoby są zawsze w jednym zbiorze. Podział jest wspólny dla wszystkich modeli i wszystkich treningów (stały seed podziału 42).

| Zbiór | Osoby (identyfikatory) | Próbki | Rysik | Dotyk | Mysz |
|---|---|---|---|---|---|
| Treningowy | 7 (8) | 2798 | 2057 | 652 | 89 |
| Walidacyjny | 6 (6) | 498 | 245 | 247 | 6 |
| Testowy | 4 (5) | 655 | 254 | 148 | 253 |

W porównaniu z KM III (1 autor w treningu, 1 w walidacji, 2 w teście) walidacja obejmuje teraz 6 osób, więc wybór najlepszej epoki nie zależy od stylu jednej osoby.

### 3. Modele

Obie reprezentacje powstają z tej samej zapisanej trajektorii. Wspólny pierwszy krok to usunięcie mikrokresek (krótszych niż 3% boku pola pisania).

| | Online (BiLSTM) | Offline (CNN) |
|---|---|---|
| Wejście | sekwencja do 256 punktów, 7 cech na punkt: `x`, `y`, `dx`, `dy`, `dt`, początek kreski, koniec kreski | obraz 64×64 px, biały znak na czarnym tle, linia 2 px, margines 4 px |
| Normalizacja | wyśrodkowanie, dłuższy bok = 1, równomierne próbkowanie wzdłuż kreski (krok 0,02) | wyśrodkowanie, dłuższy bok wypełnia pole bez marginesu |
| Architektura | 2 warstwy BiLSTM po 64 jednostki, dropout 0,3, uśrednienie po prawdziwych punktach (maska), softmax 92 | 4 bloki Conv 3×3 → MaxPool → Dropout 0,3 (filtry 32/64/128/256), Flatten, dropout 0,5, softmax 92 |
| Parametry | 147 548 | 764 764 |

**Trening (identyczny dla obu modeli):**
- Keras (TensorFlow), Adam (lr 0,001), batch 32, do 150 epok,
- wczesne zatrzymanie na dokładności walidacyjnej (cierpliwość 25 epok, przywrócenie najlepszych wag), zmniejszanie lr ×0,5 po 5 epokach bez poprawy (minimum 1e-5),
- augmentacja trajektorii (dla CNN przed rasteryzacją), te same rodzaje zniekształceń dla obu modeli: obrót ±10°, skalowanie ±10%, pochylenie ±0,15, szum położenia 1%, tempo pisania ±20%,
- CPU laptopa, bez GPU.

Żadna z architektur nie była dostrajana na zbiorze testowym. Hiperparametry są wspólne dla obu modeli i nie były systematycznie przeszukiwane.

### 4. Plan eksperymentów

- **Warianty główne:** BiLSTM i CNN, każdy trenowany **10 razy** z różnymi seedami (1–10). Raportowana jest średnia i odchylenie standardowe.
- **Ablacje modelu online** (po 5 seedów, 1–5):
  - **bez czasu** – usunięta cecha `dt`, model widzi tylko kształt ruchu,
  - **losowa kolejność kresek** – kreski każdej próbki raz przetasowane (kierunek w obrębie kreski bez zmian). Sprawdza, czy model korzysta z kolejności kresek.
- **Metryki:** top-1, top-5, macro-F1, wyniki według urządzenia, czas treningu, czas predykcji jednej próbki, rozmiar modelu.
- **Istotność:** test McNemara dla modeli z tym samym seedem (te same próbki testowe).

Całość uruchamia jedno polecenie (`python -m kana_ml.pipeline`). Badanie trwało 11 h (30 treningów).

### 5. Wyniki

Zbiór testowy: 655 próbek od 4 osób spoza treningu. Losowe zgadywanie daje ok. 1%.

| Wariant | Seedy | Top-1 | Top-5 | Macro-F1 | Czas treningu | Epoki | Predykcja 1 próbki | Parametry |
|---|---|---|---|---|---|---|---|---|
| **CNN (offline)** | 10 | **95,3% ± 0,6** | 99,98% | 0,953 | 384 s | 61 | 2,2 ms | 764 764 |
| BiLSTM (online) | 10 | 82,3% ± 6,4 | 98,8% | 0,816 | 1617 s | 102 | 18,6 ms | 147 548 |
| BiLSTM bez `dt` | 5 | 84,1% ± 7,2 | 98,7% | 0,835 | 1479 s | 90 | 28,4 ms | 147 036 |
| BiLSTM, losowa kolejność kresek | 5 | 86,9% ± 2,3 | 99,3% | 0,861 | 2408 s | 108 | 26,3 ms | 147 548 |

Wyniki poszczególnych seedów (top-1 na teście):

| Seed | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| CNN | 95,3 | 95,0 | 95,3 | 94,7 | 94,4 | 95,6 | 95,7 | 95,4 | 95,1 | 96,6 |
| BiLSTM | 79,4 | 84,6 | 73,9 | 82,4 | 72,4 | 87,6 | 76,8 | 87,2 | 90,1 | 89,0 |

**Test McNemara (CNN i BiLSTM z tym samym seedem):** CNN jest lepszy przy każdym z 10 seedów. Próbek rozpoznanych tylko przez CNN było od 51 do 157, a tylko przez BiLSTM od 11 do 18. Wartości p od 1,4·10⁻³² do 8,8·10⁻⁵.

**Według urządzenia** (średnia z seedów):

| Wariant | Rysik (n = 254) | Mysz (n = 253) | Dotyk (n = 148) |
|---|---|---|---|
| CNN (offline) | 96,5% | 95,1% | 93,5% |
| BiLSTM (online) | 84,3% | 82,2% | 79,3% |

Oba modele najsłabiej radzą sobie z dotykiem. Kolejność urządzeń jest taka sama dla obu modeli, a różnica między nimi (12–14 pp.) podobna dla każdego urządzenia.

**Koszt:** CNN trenuje się ok. 4 razy krócej, a jedną próbkę rozpoznaje ok. 8 razy szybciej, mimo że ma 5 razy więcej parametrów. Pliki modeli w formacie aplikacji (NumPy) mają 2,8 MB (CNN) i 0,55 MB (BiLSTM).

![](dokladnosc-warianty.png)

![](dokladnosc-urzadzenia.png)

![](krzywe-uczenia-online-offline.png)

### 6. Ablacje

<!-- TODO (Paulina): potwierdzić sformułowanie wniosku. -->

Ablacje porównuje się z seedami 1–5 modelu głównego, których średnia wynosi 78,5% (niższa niż średnia z 10 seedów, 82,3%).

- **Bez `dt`:** 84,1%. Usunięcie informacji o czasie nie pogorszyło wyniku.
- **Losowa kolejność kresek:** 86,9%, przy wyraźnie mniejszym rozrzucie (± 2,3 pp.).

Rozrzut między seedami jest tak duży, że z 5 seedów nie da się stwierdzić, że ablacje są lepsze od modelu głównego. Bezpieczny wniosek brzmi: **nie ma dowodu, że model online korzysta z czasu pisania ani z kolejności kresek**. Przy obecnej ilości danych BiLSTM prawdopodobnie rozpoznaje głównie kształt, czyli tę samą informację, którą ma CNN, tylko w trudniejszej do nauczenia postaci.

### 7. Typowe pomyłki

Odsetek próbek testowych pary, które model zaklasyfikował jako drugi znak z pary (średnia z seedów):

| Para | Próbki | BiLSTM | CNN |
|---|---|---|---|
| へ/ヘ | 14 | 49% | 64% |
| ソ/ツ | 15 | 25% | 0% |
| や/ヤ | 13 | 22% | 0% |
| せ/セ | 15 | 17% | 0% |
| シ/ン | 16 | 11% | 0% |
| り/リ | 16 | 10% | 9% |
| は/ほ | 15 | 9% | 0% |
| ソ/ン | 16 | 0% | 6% |

- **へ/ヘ** jest nierozróżnialne dla obu modeli. Te znaki mają ten sam kształt i różnią się tylko kontekstem, więc pojedynczy znak nie zawiera informacji, która pozwoliłaby je odróżnić.
- **り/リ** jest trudne dla obu modeli w podobnym stopniu.
- BiLSTM myli pary hiragana–katakana różniące się proporcjami (や/ヤ, せ/セ) i katakanę o podobnym ruchu (ソ/ツ, シ/ン), z którymi CNN nie ma problemu.
- **ソ/ン** to jedyna para, przy której to CNN myli się częściej: na obrazie oba znaki wyglądają podobnie, a różni je kierunek drugiej kreski, który widać w trajektorii.

### 8. Fuzja modeli (wynik dodatkowy)

Oprócz porównania sprawdzono, czy połączenie obu modeli daje coś więcej niż sam CNN. Fuzja to średnia ważona prawdopodobieństw: `p = w · p_CNN + (1 − w) · p_BiLSTM`. Wagę `w` wybrano na walidacji (najmniejsza strata logarytmiczna, siatka co 0,05), bez zaglądania do testu.

| Wariant | Top-1 (10 seedów) |
|---|---|
| CNN | 95,3% ± 0,6 |
| BiLSTM | 82,3% ± 6,4 |
| Fuzja, waga z walidacji | 95,4% ± 0,7 |
| Fuzja, stała waga 0,5 | 95,8% ± 0,3 |
| Górna granica: któryś z modeli trafia | 97,4% ± 0,6 |

- Wybrane wagi CNN to 0,8–1,0, więc fuzja w praktyce opiera się na CNN. Różnica między fuzją z wagą z walidacji a samym CNN nie jest istotna (McNemar, p ≥ 0,25 dla każdego seedu).
- Górna granica 97,4% pokazuje, że modele mylą się częściowo w różnych miejscach, ale prosta średnia nie potrafi tego wykorzystać.
- Fuzja zmniejsza pomyłki CNN w parze ソ/ン (6% → 3,75%).

Fuzja jest dostępna w aplikacji. Na ekranie wyniku widać wynik fuzji i osobno, co rozpoznał każdy model. Para modeli przygotowana do wdrożenia (CNN seed 3, BiLSTM seed 10) ma wagę 0,9 i na teście 95,3%.

### Modele w aplikacji

W ćwiczeniu (`/write`) wynik pokazuje trzy wiersze: fuzję, która decyduje o ocenie „Poprawnie/Niepoprawnie”, oraz osobno model offline i online. Pod nimi jest zdanie, który model rozpoznał zadany znak. Użytkownik nadal może zmienić ocenę. W panelu recenzji szczegóły próbki pokazują wynik fuzji z prawdopodobieństwem, najlepsze klasy i wynik każdego modelu z jego wersją.

Model nie działa w trybie zbierania danych: tam aplikacja nie pokazuje wyniku, żeby nie wpływać na sposób pisania.

Zrzuty wykonano na lokalnej kopii aplikacji z wdrażanymi modelami (fuzja, waga 0,9) i testową bazą danych. Znaki narysowano skryptem po kształtach wzorców KanjiVG, dlatego kreski są bardziej regularne niż w prawdziwym piśmie. W przypadku „tylko model offline” kreski narysowano w odwrotnej kolejności, a w przypadku „żaden model” narysowano マ zamiast ア.

| Oba modele poprawnie | Tylko model offline | Żaden model |
|---|---|---|
| ![](wynik-oba-poprawnie.png) | ![](wynik-tylko-offline.png) | ![](wynik-zaden.png) |

| Panel – lista | Panel – szczegóły próbki |
|---|---|
| ![](panel-lista.png) | ![](panel-szczegoly.png) |

| Telefon – pisanie | Telefon – wynik |
|---|---|
| ![](telefon-pisanie.png) | ![](telefon-wynik.png) |

### 9. Interpretacja

<!-- TODO (Paulina): sprawdzić, czy zgadzasz się z tymi hipotezami i ich kolejnością. -->

- **Model offline jest wyraźnie lepszy i stabilniejszy.** Przewaga 13 pp. jest istotna przy każdym seedzie, a rozrzut CNN jest 10 razy mniejszy.
- **To nie wynika z dostrojenia CNN.** Oba modele mają te same ustawienia treningu i żaden nie był dostrajany. Nie można jednak wykluczyć, że lepiej dobrana architektura online zmniejszyłaby różnicę.
- **Problem BiLSTM to przede wszystkim niestabilność uczenia.** Ta sama architektura daje od 72% do 90% zależnie od seedu, a najlepsza epoka waha się od 43 do 114. Najlepsze seedy dochodzą do 90%, więc model potrafi nauczyć się znacznie więcej, ale trening nie trafia tam w powtarzalny sposób.
- **Hipoteza: obraz jest odporny na zmienność ruchu.** Różne osoby piszą ten sam znak z różną szybkością, a drobne różnice w przebiegu kreski zmieniają sekwencję punktów bardziej niż obraz. Ablacje pokazują, że informacja o czasie i kolejności nie pomaga modelowi online przy obecnej ilości danych.
- **Dane online zawierają informację, której brak w obrazie** (ソ/ン), co widać w górnej granicy fuzji. Do jej wykorzystania potrzeba więcej danych i stabilniejszego modelu online.

### 10. Ograniczenia

- 17 osób, w teście 4. Wyniki według urządzenia i pomyłki w parach opierają się na 10–16 próbkach na parę i 148–254 próbkach na urządzenie.
- Jeden podział po autorach. Inny przydział osób do zbiorów mógłby dać inne liczby.
- Ablacje mają po 5 seedów, co przy rozrzucie BiLSTM nie pozwala rozstrzygnąć różnic między wariantami online.
- Hiperparametry obu modeli ustalono z góry i nie były przeszukiwane.
- Próbki ze złą kolejnością kresek odrzucono, więc wyniki dotyczą pisma zgodnego z wzorcem.
- Mysz w treningu to tylko 89 próbek, a w teście 253. Wynik dla myszy mierzy więc przenoszenie modelu na słabo reprezentowane urządzenie.

### 11. Wnioski

1. Przy 17 autorach i ok. 2800 próbkach treningowych model offline (CNN na obrazie 64×64) rozpoznaje pismo nowych osób lepiej (95,3% wobec 82,3%), stabilniej, szybciej i taniej w treningu niż model online (BiLSTM).
2. Model online nie wykorzystuje przy tej ilości danych czasu ani kolejności kresek. Jego główną słabością jest niestabilność uczenia.
3. Fuzja nie poprawia istotnie wyniku CNN, ale pokazuje, że modele częściowo się uzupełniają (górna granica 97,4%).
4. Najsłabszym urządzeniem dla obu modeli jest dotyk.
