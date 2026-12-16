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
