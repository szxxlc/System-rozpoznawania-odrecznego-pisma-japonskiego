# Diagramy kolejności kresek (KanjiVG)

Pliki SVG w tym katalogu pochodzą z projektu [KanjiVG](https://github.com/KanjiVG/kanjivg) (strona: https://kanjivg.tagaini.net), wydanie `r20260714`.

- Autor: Ulrich Apel.
- Licencja: [Creative Commons Attribution-Share Alike 3.0](https://creativecommons.org/licenses/by-sa/3.0/) (CC BY-SA 3.0).
- Pliki są użyte bez żadnych zmian (identyczne bajt w bajt z oryginałami), więc wystarczy zachować to uznanie autorstwa i licencję.
- Jest 92 plików – po jednym na klasę z `shared/classes.json`; nazwa pliku to punkt kodowy znaku zapisany 5 cyframi szesnastkowymi małymi literami (np. `03042.svg` dla U+3042).

## Odtworzenie plików

```bash
cd frontend
npm run fetch:kanjivg
```

Skrypt `scripts/fetch-kanjivg.mjs` pobiera pliki z przypiętego wydania `r20260714` i kończy się błędem przy każdej odpowiedzi innej niż 200.
