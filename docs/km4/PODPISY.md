# Podpisy rysunków (rysunki nie mają tytułów)

## dokladnosc-warianty.png

```latex
\begin{figure}[htbp]
  \centering
  \includegraphics[width=\linewidth]{dokladnosc-warianty.png}
  \caption{Dokładność top-1 na zbiorze testowym (655 próbek autorów nieobecnych w treningu) dla każdego wariantu. Punkty: pojedyncze treningi z różnymi ziarnami losowania (10 dla wariantów głównych, 5 dla ablacji), kreska: średnia.}
  \label{fig:dokladnosc-warianty}
\end{figure}
```

## dokladnosc-urzadzenia.png

```latex
\begin{figure}[htbp]
  \centering
  \includegraphics[width=\linewidth]{dokladnosc-urzadzenia.png}
  \caption{Dokładność top-1 modelu online (BiLSTM) i offline (CNN) według urządzenia wejściowego, średnia z ziaren losowania; $n$ to liczba próbek testowych.}
  \label{fig:dokladnosc-urzadzenia}
\end{figure}
```

## krzywe-uczenia-online-offline.png

```latex
\begin{figure}[htbp]
  \centering
  \includegraphics[width=\linewidth]{krzywe-uczenia-online-offline.png}
  \caption{Dokładność top-1 w kolejnych epokach treningu modelu online i offline: (a) zbiór treningowy, (b) zbiór walidacyjny. Kropka oznacza epokę, której wagi zachowano.}
  \label{fig:krzywe-online-offline}
\end{figure}
```

## wynik-oba-poprawnie.png, wynik-tylko-offline.png, wynik-zaden.png

```latex
\begin{figure}[htbp]
  \centering
  \begin{subfigure}{0.32\linewidth}\includegraphics[width=\linewidth]{wynik-oba-poprawnie.png}\caption{}\end{subfigure}
  \hfill
  \begin{subfigure}{0.32\linewidth}\includegraphics[width=\linewidth]{wynik-tylko-offline.png}\caption{}\end{subfigure}
  \hfill
  \begin{subfigure}{0.32\linewidth}\includegraphics[width=\linewidth]{wynik-zaden.png}\caption{}\end{subfigure}
  \caption{Ekran wyniku w trybie ćwiczenia z fuzją modeli: (a) oba modele rozpoznały zadany znak, (b) zadany znak rozpoznał tylko model offline, (c) żaden model nie rozpoznał zadanego znaku. O ocenie decyduje wynik połączenia obu modeli.}
  \label{fig:ekran-wyniku}
\end{figure}
```

## panel-lista.png, panel-szczegoly.png

```latex
\begin{figure}[htbp]
  \centering
  \begin{subfigure}{0.49\linewidth}\includegraphics[width=\linewidth]{panel-lista.png}\caption{}\end{subfigure}
  \hfill
  \begin{subfigure}{0.49\linewidth}\includegraphics[width=\linewidth]{panel-szczegoly.png}\caption{}\end{subfigure}
  \caption{Panel recenzji: (a) lista próbek z filtrami, (b) szczegóły próbki z wynikiem fuzji i wynikami obu modeli.}
  \label{fig:panel-recenzji}
\end{figure}
```

## telefon-pisanie.png, telefon-wynik.png

```latex
\begin{figure}[htbp]
  \centering
  \begin{subfigure}{0.3\linewidth}\includegraphics[width=\linewidth]{telefon-pisanie.png}\caption{}\end{subfigure}
  \hspace{1em}
  \begin{subfigure}{0.3\linewidth}\includegraphics[width=\linewidth]{telefon-wynik.png}\caption{}\end{subfigure}
  \caption{Aplikacja na telefonie: (a) pisanie znaku w trybie ćwiczenia, (b) wynik rozpoznania.}
  \label{fig:telefon}
\end{figure}
```
