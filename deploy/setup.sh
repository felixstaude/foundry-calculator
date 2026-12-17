#!/usr/bin/env bash
# One-time setup of the Foundry Calculator with groups on a Debian server with nginx + certbot.
# Run as root:  sudo bash setup.sh   (safe to run again; it only adds what is missing)
#
# Creates:
#   user foundrycalc (no login shell)          /home/foundrycalc/app  (git clone, auto-updated from main)
#   /home/foundrycalc/data/groups.db (SQLite)  /home/foundrycalc/backups (daily, 14 kept)
#   systemd: foundry-calc.service (node on 127.0.0.1:3200), foundry-calc-update.timer (every 5 min),
#            foundry-calc-backup.timer (daily)
#   nginx:   sites-available/foundry.felixstaude.de (+ link in sites-enabled), HTTPS via certbot
set -euo pipefail

DOMAIN="${DOMAIN:-foundry.felixstaude.de}"
APP_USER=foundrycalc
HOME_DIR=/home/$APP_USER
APP_DIR=$HOME_DIR/app
PORT="${PORT:-3200}"
REPO=https://github.com/felixstaude/foundry-calculator.git

[[ $EUID -eq 0 ]] || { echo "Bitte mit sudo ausführen."; exit 1; }
command -v node >/dev/null || { echo "node fehlt"; exit 1; }
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[[ $NODE_MAJOR -ge 22 ]] || { echo "Node 22.13+ nötig (gefunden: $(node -v))"; exit 1; }

echo "== Benutzer $APP_USER"
id $APP_USER >/dev/null 2>&1 || useradd --system --create-home --home-dir $HOME_DIR --shell /usr/sbin/nologin $APP_USER
install -d -o $APP_USER -g $APP_USER -m 750 $HOME_DIR/data $HOME_DIR/backups

echo "== Code nach $APP_DIR"
if [[ ! -d $APP_DIR/.git ]]; then
  sudo -u $APP_USER git clone --quiet $REPO $APP_DIR
fi
sudo -u $APP_USER env HOME=$HOME_DIR bash $APP_DIR/deploy/update.sh --build-only

echo "== systemd"
for unit in foundry-calc.service foundry-calc-update.service foundry-calc-update.timer foundry-calc-backup.service foundry-calc-backup.timer; do
  sed -e "s#@PORT@#$PORT#g" -e "s#@APP_DIR@#$APP_DIR#g" -e "s#@HOME_DIR@#$HOME_DIR#g" -e "s#@USER@#$APP_USER#g" \
    $APP_DIR/deploy/systemd/$unit > /etc/systemd/system/$unit
done
systemctl daemon-reload
systemctl enable --now foundry-calc.service foundry-calc-update.timer foundry-calc-backup.timer
systemctl restart foundry-calc.service

echo "== nginx"
SITE=/etc/nginx/sites-available/$DOMAIN
if [[ ! -f $SITE ]]; then
  sed -e "s#@DOMAIN@#$DOMAIN#g" -e "s#@PORT@#$PORT#g" $APP_DIR/deploy/nginx.conf > $SITE
fi
ln -sf $SITE /etc/nginx/sites-enabled/$DOMAIN
nginx -t
systemctl reload nginx

echo "== HTTPS"
SERVER_IP=$(curl -4 -s https://api.ipify.org || true)
DNS_IP=$(getent ahostsv4 $DOMAIN | awk 'NR==1{print $1}' || true)
if [[ -n "$DNS_IP" && "$DNS_IP" == "$SERVER_IP" ]]; then
  grep -q 'ssl_certificate' $SITE || certbot --nginx --non-interactive --redirect -d $DOMAIN --agree-tos --register-unsafely-without-email --keep-until-expiring || \
    echo "certbot fehlgeschlagen – später erneut: sudo certbot --nginx -d $DOMAIN"
else
  echo "DNS für $DOMAIN zeigt noch nicht auf diesen Server ($DNS_IP statt $SERVER_IP)."
  echo "Sobald der Eintrag steht: sudo certbot --nginx -d $DOMAIN"
fi

sleep 1
curl -fsS http://127.0.0.1:$PORT/api/health >/dev/null && echo "== Fertig: Server läuft auf 127.0.0.1:$PORT, Seite: https://$DOMAIN"
