# Materiał do raportu KM III – aplikacja MOMO

**MOMO** to aplikacja webowa do zbierania trajektorii pisma odręcznego (online handwriting) 92 znaków kana (hiragana i katakana) z mechanizmem Human-in-the-Loop: model AI ocenia napisany znak, a osoba pisząca może tę ocenę zaakceptować lub zmienić. Zebrane próbki, po weryfikacji przez recenzenta, tworzą zbiór uczący dla modeli rozpoznawania. Aplikacja jest wdrożona pod adresem <https://momo.adrian-goral.dev>.

> **Uwaga:** predyktor jest na razie atrapą (wynik losowy, ale deterministyczny dla danej próbki). Wyniki na zrzutach ekranu nie odzwierciedlają jakości prawdziwego modelu, a ekran wyniku informuje o tym użytkownika.

## Przepływ działania aplikacji

1. **Zgoda.** Przy pierwszym wejściu użytkownik czyta treść zgody (wersja 2), potwierdza, że ma ukończone 18 lat, i opcjonalnie odpowiada na pytania o siebie. Aplikacja nadaje pseudonimowy identyfikator autora (`writer_id`), a zgoda jest zapisywana także na serwerze (dowód zgody).
2. **Pisanie.** Dostępne są dwa tryby: *ćwiczenie* (`/write`: widoczna tylko transkrypcja romaji, znak pisze się z pamięci) oraz *zbieranie danych* (`/collect`: widoczny wzorzec znaku i kolejność kresek z KanjiVG). Pole do pisania korzysta z Pointer Events (mysz, palec, rysik); dla każdej kreski zapisywane są punkty `x, y, t`, a przy pisaniu rysikiem także nacisk (`p`).
3. **Zapis próbki przed predykcją.** Próbka (kreski, urządzenie, zadanie, wersja zgody) jest walidowana względem wspólnego schematu i zapisywana na serwerze zanim zostanie uruchomiony model.
4. **Predykcja.** Backend wywołuje predyktor z pakietu `kana_ml` (obecnie atrapa) i zapisuje wynik w sekcji `inference`.
5. **Wynik.** Ekran pokazuje wzorzec, własny zapis (z możliwością odtworzenia), znak do napisania oraz rozpoznany znak. Użytkownik **akceptuje** ocenę AI albo **zmienia** ją („Zmieniam na poprawnie” / „Zmieniam na niepoprawnie”). Predykcja AI, decyzja użytkownika i zweryfikowana etykieta to trzy osobne pola rekordu.
6. **Panel recenzji.** Recenzent (dostęp tylko z tokenem) przegląda listę próbek z filtrami, odtwarza kreski i zapisuje decyzję: zweryfikowana, odrzucona lub niezweryfikowana, z właściwą klasą i informacją, czy próbka nadaje się do uczenia.

## Architektura

```
przeglądarka (React + Vite + TypeScript)
        │  HTTPS, /api/*
        ▼
FastAPI ── kana_ml (adapter predyktora: obecnie atrapa)
        │
        ▼
SQLite (schemat zarządzany migracjami Alembic)

shared/: schemat próbki (JSON Schema) i zestaw klas – ten sam kontrakt
         używany przez frontend (generowane typy), backend (walidacja) i ml
```

- **Frontend** (`frontend/`): aplikacja jednostronicowa z React Routerem; ekrany zgody, pisania (oba tryby), wyniku i panelu recenzji. Typy próbki są generowane ze schematu JSON.
- **Backend** (`backend/`): FastAPI + SQLAlchemy + SQLite; endpointy zgód, próbek, predykcji, oceny użytkownika i panelu weryfikacji. Walidacja próbki odbywa się względem `shared/sample.schema.json`. Ten sam proces serwuje zbudowany frontend.
- **Kontrakt danych** (`shared/`, [docs/kontrakt-danych.md](../kontrakt-danych.md)): schemat próbki i zestaw klas wspólne dla frontendu, backendu i modułu ML.
- **Wdrożenie** ([docs/wdrozenie.md](../wdrozenie.md)): Raspberry Pi w Polsce, usługa systemd, publiczny HTTPS przez Cloudflare Tunnel, GitHub Actions (CI oraz ręczny deploy przez SSH), codzienne kopie zapasowe bazy (nie przechodzą przez GitHub).

## Zrzuty ekranu

### Zgoda

![Ekran zgody](01-zgoda.png)

Ekran zgody: treść zgody v2, pole potwierdzenia pełnoletności i opcjonalne pytania.

### Pisanie

![Tryb ćwiczenia](02-cwiczenie.png)

Tryb ćwiczenia (`/write`): widoczna tylko transkrypcja romaji, znak pisany z pamięci.

![Tryb zbierania danych](03-zbieranie-danych.png)

Tryb zbierania danych (`/collect`): wzorzec znaku, kolejność kresek z KanjiVG i pole do pisania. Szara linia pod polem (kreski, punkty, urządzenie, nacisk) to podsumowanie widoczne tylko w trybie deweloperskim.

### Wynik – akceptacja oceny

![Wynik: AI ocenia poprawnie](04-wynik-ai-poprawnie.png)

Wynik, gdy AI uznało zapis za poprawny; użytkownik może kliknąć „Akceptuję wynik”.

![Potwierdzenie akceptacji](04-wynik-akceptacja-po.png)

Potwierdzenie po zaakceptowaniu oceny.

### Wynik – zmiana oceny

![Wynik: AI ocenia niepoprawnie](05-wynik-ai-niepoprawnie.png)

Wynik, gdy AI (atrapa) uznało zapis za niepoprawny, choć użytkownik uważa inaczej.

![Potwierdzenie zmiany oceny](05-wynik-zmiana-oceny-po.png)

Potwierdzenie po wybraniu „Zmieniam na poprawnie”.

### Widok na telefonie

![Zbieranie danych na telefonie](06-telefon-zbieranie.png)

Układ responsywny (szerokość 390 px) w trybie zbierania danych.

### Panel recenzji

![Panel recenzji – lista](07-panel-recenzji-lista.png)

Lista próbek z filtrami (klasa oczekiwana i przewidziana, zmiana oceny, urządzenie, tryb, status).

![Panel recenzji – szczegóły](08-panel-recenzji-szczegoly.png)

Szczegóły próbki: odtwarzanie kresek i formularz recenzji.

Zrzuty wykonano na lokalnym serwerze deweloperskim z danymi testowymi; znaki zostały narysowane wzdłuż ścieżek kresek KanjiVG przez zautomatyzowany test przeglądarkowy (Playwright w Microsoft Edge).
