#!/usr/bin/env bash
# One-time Raspberry Pi setup for the "Deploy Prod" and "App Control" GitHub Actions workflows.
# Run it on the Pi as a user with sudo, from a copy of the deploy/ directory (it installs the
# systemd units lying next to it), passing the PUBLIC deploy key:
#   sudo bash setup-pi.sh "ssh-ed25519 AAAA... momo-deploy"
# Safe to run again.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run with sudo." >&2
  exit 1
fi
pubkey="${1:?Pass the public deploy key as the first argument}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

apt-get install -y rsync curl python3

# A dedicated user, so the deploy key can't touch anything else on the Pi.
id momo >/dev/null 2>&1 || useradd -m -s /bin/bash momo
usermod -aG systemd-journal momo   # lets App Control read the app's logs without sudo

sudo -u momo -H bash -c '
  set -e
  mkdir -p ~/app ~/data ~/backups ~/.ssh
  chmod 700 ~/data ~/backups ~/.ssh
  [ -x ~/.local/bin/uv ] || curl -LsSf https://astral.sh/uv/install.sh | sh
'
keys=/home/momo/.ssh/authorized_keys
touch "$keys"
grep -qxF "$pubkey" "$keys" || printf '%s\n' "$pubkey" >> "$keys"
chown momo:momo "$keys"
chmod 600 "$keys"

# The only commands the deploy user may run as root.
sudoers=/etc/sudoers.d/momo
cat > "$sudoers.tmp" <<'SUDO'
momo ALL=(root) NOPASSWD: /usr/bin/systemctl restart momo, /usr/bin/systemctl stop momo, /usr/bin/systemctl start momo
SUDO
visudo -cf "$sudoers.tmp"
chmod 440 "$sudoers.tmp"
mv "$sudoers.tmp" "$sudoers"

# systemd units: the app (started by the first deploy) and the daily backup timer.
for unit in momo.service momo-backup.service momo-backup.timer; do
  install -m 644 "$here/$unit" "/etc/systemd/system/$unit"
done
systemctl daemon-reload
# Pick up a changed unit; a stopped app (e.g. via App Control) stays stopped.
if systemctl is-active --quiet momo.service; then
  systemctl restart momo.service
fi
systemctl enable momo.service
systemctl enable --now momo-backup.timer

if grep -Eqi '^\s*AllowUsers' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf 2>/dev/null; then
  echo "WARNING: sshd has AllowUsers set. Add 'momo' there and reload sshd." >&2
fi

echo "Done. Next: Cloudflare Tunnel, GitHub secrets and the first 'Deploy Prod' run (docs/wdrozenie.md)."
