# Wdrożenie (Raspberry Pi + Cloudflare Tunnel)

Aplikacja MOMO działa na tym samym Raspberry Pi co inne usługi, jako usługa systemd (bez Dockera). Publiczny HTTPS zapewnia istniejący Cloudflare Tunnel. Wdrożenie jest ręczne (GitHub Actions → SSH), wzorowane na bocie `advent-calendar-discord-bot`.

## Architektura

```
przeglądarka --HTTPS--> Cloudflare --Tunnel--> cloudflared (Pi) --> http://localhost:8100
                                                                      |
                                              uvicorn (127.0.0.1:8100, usługa `momo`)
                                              ├─ /api/*   FastAPI (próbki, zgody, predykcja, panel weryfikacji)
                                              └─ pozostałe ścieżki: frontend z frontend/dist (fallback SPA)
                                                                      |
                                              /home/momo/data/kana.sqlite3  (poza repozytorium)
```

- Jeden proces, jeden origin: brak CORS, brak nginx/Caddy. Aplikacja nasłuchuje wyłącznie na `127.0.0.1`.
- Użytkownik `momo`; kod w `/home/momo/app`, dane w `/home/momo/data`, kopie w `/home/momo/backups`.
- Frontend jest budowany w GitHub Actions (Node 24) i wysyłany jako `frontend/dist` – na Pi nie ma Node. Python pobiera `uv`.
- `PROD_ENV` (sekret GitHub) trafia do `/home/momo/app/backend/.env` (uprawnienia 600).

## Jednorazowa konfiguracja

Dodawanie sekretów w repozytorium wymaga uprawnień administratora (właściciel repozytorium: `szxxlc`).

### 1. Klucz deployowy

Na swoim komputerze (bez hasła, bo używa go Actions):

```bash
ssh-keygen -t ed25519 -f momo-deploy -C momo-deploy -N ""
```

`momo-deploy.pub` idzie na Pi (krok 2), `momo-deploy` (prywatny) do sekretu `DEPLOY_SSH_KEY` (krok 4). Plików nie commituj.

### 2. Skrypt `setup-pi.sh` na Pi

Skopiuj katalog `deploy/` na Pi (np. `git clone` repozytorium) i uruchom z kluczem **publicznym**:

```bash
sudo bash deploy/setup-pi.sh "ssh-ed25519 AAAA... momo-deploy"
```

Skrypt (idempotentny): instaluje `rsync`, `curl`, `python3`; tworzy użytkownika `momo` (w grupie `systemd-journal`), katalogi `app`, `data`, `backups` (700), `uv`, klucz w `authorized_keys`, wpis sudoers `/etc/sudoers.d/momo` (tylko `systemctl start|stop|restart momo`) oraz instaluje i włącza `momo.service` i `momo-backup.timer`. Ostrzeże, jeśli `sshd` ma `AllowUsers` bez `momo` (wtedy dopisz `momo` i przeładuj `sshd`). SSH na Pi słucha na porcie 2025 (jak w bocie).

### 3. Cloudflare Tunnel: `momo.adrian-goral.dev` → `http://localhost:8100`

Tunel jest już skonfigurowany dla innych usług; trzeba dodać nową nazwę hosta.

**Tunel zarządzany lokalnie** (plik `config.yml`, zwykle `/etc/cloudflared/config.yml`): dodaj wpis w `ingress` **przed** końcową regułą `http_status:404`:

```yaml
ingress:
  # ... istniejące wpisy ...
  - hostname: momo.adrian-goral.dev
    service: http://localhost:8100
  - service: http_status:404
```

Następnie rekord DNS i restart:

```bash
cloudflared tunnel route dns <nazwa-lub-UUID-tunelu> momo.adrian-goral.dev
sudo systemctl restart cloudflared
```

**Tunel zarządzany w panelu** (Zero Trust → Networks → Tunnels → wybrany tunel → Edit → *Public Hostname* → Add): Subdomain `momo`, Domain `adrian-goral.dev`, Type `HTTP`, URL `localhost:8100`. Rekord DNS panel doda sam.

### 4. Sekrety repozytorium

Settings → Secrets and variables → Actions → New repository secret:

| Sekret | Wartość |
|---|---|
| `DEPLOY_SSH_KEY` | zawartość prywatnego klucza `momo-deploy` |
| `DEPLOY_HOST` | publiczny adres lub nazwa hosta Pi |
| `DEPLOY_KNOWN_HOSTS` | wynik `ssh-keyscan -p 2025 <host>` (uruchomiony z zaufanej sieci) |
| `PROD_ENV` | cała zawartość `.env` wg [`deploy/prod.env.example`](../deploy/prod.env.example) |

### 5. Tokeny recenzentów

Jeden token na osobę, wstaw do `KANA_REVIEWER_TOKENS` w `PROD_ENV` (format `anna:<token>,jan:<token>`):

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Zmiana tokenów = edycja sekretu `PROD_ENV` i ponowny deploy.

### 6. Pierwszy deploy

Actions → **Deploy Prod** → Run workflow (gałąź `main`, pole `commit` puste). Workflow: wybiera commit (musi być na `main`) → uruchamia testy (`ci.yml`) → buduje frontend → `rsync` kodu na Pi → zapisuje `.env` → `uv sync --frozen --no-dev` → restart `momo` → sprawdza `systemctl is-active` i `curl http://127.0.0.1:8100/api/health` (ponawia do ok. 30 s; przy błędzie wypisuje 50 ostatnich linii logu).

### 7. Weryfikacja

Otwórz <https://momo.adrian-goral.dev/api/health> (oczekiwane `{"status":"ok"}`) oraz <https://momo.adrian-goral.dev/>. W Actions → **App Control** → `status` zobaczysz wdrożoną wersję (plik `REVISION`).

## Rollback

**Deploy Prod** z polem `commit` ustawionym na starszy commit z `main` (musi być jego przodkiem). Baza danych nie jest cofana; migracje Alembica idą tylko do przodu – przy rollbacku sprzed migracji najpierw przywróć kopię bazy (sekcja Kopie zapasowe).

## App Control

Actions → **App Control** (gałąź `main`): `logs` (pole `lines`), `status`, `stop`, `start`, `restart`. Działa w tej samej grupie współbieżności co deploy, więc nie nakłada się na wdrożenie. Logi na Pi: `journalctl -u momo -f`.

## Prywatność logów (#62)

Zgoda v3 (`docs/zgoda.md`) obiecuje, że nie przechowujemy adresów IP uczestników. Uvicorn domyślnie **ufa nagłówkom proxy** (`proxy_headers=True`, zaufany adres `127.0.0.1` lub zmienna `FORWARDED_ALLOW_IPS`), a `cloudflared` łączy się właśnie z `127.0.0.1` i przekazuje `X-Forwarded-For` – samo pominięcie `--proxy-headers` nie wystarcza i do logu trafia prawdziwy IP uczestnika. Dlatego `momo.service` uruchamia uvicorna z **`--no-proxy-headers`** (bez `--proxy-headers` i `--forwarded-allow-ips`): log dostępowy (`journalctl -u momo`, App Control → `logs`) pokazuje zawsze `127.0.0.1`. Backend nigdy nie korzysta z adresu klienta. Test `backend/tests/test_deploy_config.py` pilnuje flagi i uruchamia uvicorna z argumentami z jednostki, sprawdzając, że adres z `X-Forwarded-For` nie trafia do logu.

### Aktualizacja jednostki na Pi

Użytkownik `momo` celowo nie może instalować jednostek systemd (kontroluje kopię repozytorium, więc mógłby usunąć `User=momo` i zdobyć roota). Zrobi to admin (`eddy`):

```bash
# na komputerze
scp -P 2025 -r deploy eddy@<HOST>:~/momo-setup/
# na Pi, jako eddy
sudo install -m 644 ~/momo-setup/deploy/momo.service /etc/systemd/system/momo.service
sudo systemctl daemon-reload && sudo systemctl restart momo
```

Alternatywnie pełny, idempotentny skrypt: `sudo bash ~/momo-setup/deploy/setup-pi.sh "<klucz publiczny deployu>"` (robi też `daemon-reload` i restartuje `momo` tylko wtedy, gdy działała).

**Kontrola dryfu jednostek:** krok deployu „Check the systemd units are up to date” porównuje (`cmp -s`) `~/app/deploy/momo.service`, `momo-backup.service` i `momo-backup.timer` z `/etc/systemd/system/`. Przy różnicy deploy kończy się błędem **przed** `uv sync` i restartem (na Pi nic się nie zmienia); po aktualizacji jednostek uruchom deploy ponownie.

### Czyszczenie starych wpisów z IP

Dziennik systemd jest wspólny dla wszystkich usług na Pi i nie da się go czyścić per usługa. Jedyna metoda usuwa **wszystkie** zarchiwizowane logi, także bota:

```bash
sudo journalctl --rotate && sudo journalctl --vacuum-time=1s
```

### Weryfikacja

Zanotuj czas restartu (`systemctl show momo -p ActiveEnterTimestamp`). Wejdź z telefonu (poza Wi-Fi domu) na publiczny adres, a potem Actions → **App Control** → `logs` (lub `journalctl -u momo --since "<czas restartu>"`): we wpisach **po restarcie** ma być wyłącznie `127.0.0.1`. Starsze wpisy mogą jeszcze zawierać prawdziwe IP (patrz czyszczenie powyżej).

## Kopie zapasowe

Kopie **nigdy nie przechodzą przez GitHub** (repozytorium jest publiczne, a baza zawiera dane osobowe uczestników). Nie ma kopii poza domem w chmurze – to świadoma decyzja.

### Na Pi (timer)

`momo-backup.timer` codziennie o 03:30 (`Persistent=true` – po wyłączeniu Pi kopia robi się po starcie) uruchamia `deploy/backup.sh` jako `momo`: spójna kopia SQLite (online backup API, bezpieczna przy działającej aplikacji) → `integrity_check` → `~/backups/momo-RRRR-MM-DD.db.gz`. Zostaje 14 najnowszych `momo-*.db.gz`; inne pliki nie są ruszane (`BACKUP_KEEP` zmienia liczbę).

```bash
systemctl list-timers momo-backup.timer     # kiedy następna
sudo systemctl start momo-backup.service    # kopia teraz (po pierwszym deployu)
journalctl -u momo-backup.service           # wynik
```

**Dysk USB (opcjonalnie).** Zamontuj dysk np. w `/mnt/momo-usb` (wpis w `/etc/fstab` z `UUID=...` i opcją `nofail`), utwórz katalog `backups` należący do `momo` i ustaw cel:

```bash
sudo systemctl edit momo-backup.service
# [Service]
# Environment=BACKUP_DIR=/mnt/momo-usb/backups
```

### Pobieranie na komputer (Windows)

`deploy/pull-backup.ps1` (PowerShell 7) robi na Pi świeżą kopię, pobiera ją przez `scp` i sprawdza lokalnie: integralność gzip oraz – jeśli jest Python (`py -3` / `python`) – `PRAGMA integrity_check` i liczbę wierszy w `samples`. Bez Pythona sprawdzany jest tylko gzip. Skrypt nie zawiera sekretów; potrzebuje Twojego klucza SSH dopisanego do `/home/momo/.ssh/authorized_keys` na Pi.

```powershell
./deploy/pull-backup.ps1 -HostName <host-pi> -Destination D:\momo-backups [-Port 2025] [-User momo] [-KeyPath ~\.ssh\id_ed25519]
```

Harmonogram (Windows Task Scheduler), np. codziennie o 20:00:

```powershell
$action  = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument '-NoProfile -File "C:\sciezka\deploy\pull-backup.ps1" -HostName <host-pi> -Destination D:\momo-backups'
$trigger = New-ScheduledTaskTrigger -Daily -At 8pm
Register-ScheduledTask -TaskName 'MOMO pull backup' -Action $action -Trigger $trigger
```

Zadanie musi działać na koncie, które ma klucz SSH bez hasła lub agenta. **Kopie zawierają dane osobowe uczestników – trzymaj je wyłącznie na dysku szyfrowanym (BitLocker).**

### Przywracanie

```bash
sudo systemctl stop momo           # lub App Control -> stop
cd /home/momo/data
gunzip -c ~/backups/momo-RRRR-MM-DD.db.gz > kana.sqlite3.restore
rm -f kana.sqlite3-wal kana.sqlite3-shm
mv kana.sqlite3.restore kana.sqlite3
sudo systemctl start momo
```

Jeśli kopia jest starsza niż schemat, Alembic zmigruje bazę przy starcie.

## Bezpieczeństwo

- W logach nie ma adresów IP uczestników (patrz Prywatność logów).
- Aplikacja nasłuchuje tylko na `127.0.0.1`; na świat wystawia ją wyłącznie tunel Cloudflare.
- Dedykowany użytkownik `momo` bez dostępu do innych usług; sudo ograniczone do `start|stop|restart momo`.
- Sekrety (`DEPLOY_SSH_KEY`, `PROD_ENV`, tokeny recenzentów) tylko w sekretach GitHub; w repozytorium wyłącznie szablon `deploy/prod.env.example`. `.env` na Pi ma uprawnienia 600.
- Dane (`/home/momo/data`) i kopie (`/home/momo/backups`) mają uprawnienia 700 i leżą poza kodem; `rsync --delete` ich nie dotyka.
- Kopie zawierają dane osobowe: tylko dysk szyfrowany, nigdy GitHub.

## Czego nie ma

- Kopii zapasowej poza domem (chmura) – decyzja projektowa; ochrona przed utratą Pi to ręczne pobieranie przez `pull-backup.ps1` na szyfrowany dysk.
- Monitoringu ani alertów (status i logi: App Control).
- Automatycznego deployu po merge – wdrożenie uruchamia się ręcznie.
