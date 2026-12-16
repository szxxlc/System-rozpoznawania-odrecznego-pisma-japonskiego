# Weryfikacja próbek: kryteria odrzucenia

Każda próbka zebrana w aplikacji MOMO przed użyciem w treningu przechodzi ręczną weryfikację w panelu recenzji (`/review/quick`, opis w [frontend/README.md](../frontend/README.md)). Do treningu i oceny modeli trafiają tylko próbki zweryfikowane (`--label-source verified`). Decyzja zapisuje się w polu `review` próbki (zob. [kontrakt-danych.md](kontrakt-danych.md)) razem z historią: kto, kiedy i co zdecydował.

Recenzent porównuje zapis z wzorcem znaku i z diagramem kolejności kresek KanjiVG. Zapis odtwarza się w kolejności pisania, a po animacji każda kreska ma numer i strzałkę kierunku.

## Decyzje

| Decyzja | Kiedy | Zapis |
|---|---|---|
| **OK** | zapis to zadany znak, czytelny, z kreskami w kolejności i kierunku ze wzorca | `verified`, klasa zadana, do treningu |
| **Inny znak** | zapis jest czytelny, ale to inny znak z zestawu 92 klas niż zadany (np. hiragana zamiast katakany) | `verified`, wybrana klasa, do treningu |
| **Odrzuć** | spełnione jest któreś z kryteriów poniżej | `rejected`, nie do treningu; powód w notatce |

Przy wątpliwościach próbkę się odrzuca. Lepiej stracić jedną poprawną próbkę, niż dodać do treningu błędną etykietę.

## Kryteria odrzucenia

Przycisk powodu wpisuje do notatki jedno z trzech słów.

1. **`nieczytelny`**: liczba kresek się zgadza, ale kształt jednej lub kilku kresek odbiega od wzorca tak bardzo, że znak trudno rozpoznać. Na przykład kreska jest mocno zawinięta albo zakrzywiona tam, gdzie wzorzec ma prosty odcinek lub łagodny łuk, ma dodatkową pętlę albo haczyk, albo jest wyraźnie za krótka lub za długa.
2. **`kolejność/kierunek`**: kształt jest poprawny, ale kreski napisano w innej kolejności lub w przeciwnym kierunku niż na diagramie. Taka próbka wygląda dobrze jako obraz, jednak w danych online opisuje inny ruch pisaka. Ponieważ oba modele (online i offline) są trenowane i oceniane na tych samych próbkach, odrzuca się ją dla obu.
3. **`inne`**: pozostałe powody, w szczególności:
   - liczba kresek nie zgadza się ze wzorcem: autor dodał albo pominął kreskę, albo połączył dwie kreski w jedną,
   - zapis nie jest próbą napisania znaku (przypadkowe linie lub kształty niezwiązane ze wzorcem),
   - próbka ma jednocześnie dwa z powyższych problemów (np. jest nieczytelna i napisana w złej kolejności). Wtedy wybiera się `inne`, a nie jeden z nich.

## Co nie jest powodem odrzucenia

- **Indywidualny styl pisma** (grubsze lub krzywe linie, inne proporcje, pochylenie), jeśli znak jest czytelny, a kolejność i kierunek kresek są poprawne. Różnorodność autorów jest celem zbierania danych.
- **Położenie i wielkość znaku w polu**: preprocessing normalizuje skalę i położenie.
- **Mikrokreski z odbicia rysika** (kilka punktów w miejscu dotknięcia): usuwa je automatycznie preprocessing, kreski krótsze niż 3% boku pola (`kana_ml.cleaning`). Zapisana próbka się nie zmienia.
- **Ocena AI i ocena użytkownika**: w trybie zbierania danych nie ma predykcji ani oceny użytkownika, więc nie wpływają na weryfikację.

## Statystyki (eksport z 15.12.2026)

Okres zbierania: 3–15.12.2026. Wszystkie próbki zostały przejrzane.

| | Próbki | Udział |
|---|---|---|
| Wszystkie | 4338 | 100% |
| Zweryfikowane | 3952 | 91,1% |
| – w tym jako inny znak niż zadany | 6 | 0,1% |
| Odrzucone | 386 | 8,9% |
| – `nieczytelny` | 223 | 5,1% |
| – `kolejność/kierunek` | 109 | 2,5% |
| – `inne` | 53 | 1,2% |
| – bez powodu | 1 | 0,0% |

- **Zmiany oceny przez użytkowników:** prawie wszystkie próbki (4335 z 4338) pochodzą z trybu zbierania danych, w którym aplikacja nie pokazuje wyniku AI i nie prosi o ocenę. Ta statystyka dotyczy więc tylko trybu ćwiczenia i dla danych treningowych jej nie ma.
- **Według urządzenia** (bez próbek autorki): dotyk 20,5% odrzuconych, rysik 15,4%, mysz 8,5%.
- **Według autora:** najwięcej odrzuceń miał jeden autor, 105 z 364 próbek (28,8%).
