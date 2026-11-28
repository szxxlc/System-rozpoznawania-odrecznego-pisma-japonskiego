# backend

API w Pythonie (FastAPI): walidacja i trwały zapis próbek, predykcja przez adapter modelu, zapis oceny użytkownika, później panel weryfikacji i eksport danych.

- Każda wysłana próbka jest zapisywana **przed** wywołaniem modelu – błąd predykcji nie może zgubić danych.
- Dane (baza, eksporty) leżą poza repozytorium – ścieżka ustawiana w `.env`.

Szkielet projektu: zadanie #7.
