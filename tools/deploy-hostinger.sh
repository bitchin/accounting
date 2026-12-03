#!/bin/zsh
# Качване на счетоводството към новия сървър (Hostinger VPS 179.198.211.147, Ubuntu 24.04) → https://farfalle.com.de
#
#   zsh tools/deploy-hostinger.sh            dry-run: само показва какво ще се качи
#   zsh tools/deploy-hostinger.sh -y         build тук, качване, npm ci и рестарт
#   zsh tools/deploy-hostinger.sh --setup    еднократна настройка като root (Node 22, pm2, библиотеки за PDF,
#                                            Apache proxy, автостарт); безопасно е да се пусне пак
#
# Качва това, което е в папката, от която се пуска скриптът (включително некомитнати промени).
# За качване само на комитнатото: git worktree add /tmp/acc-deploy main && cd /tmp/acc-deploy && npm ci && zsh tools/deploy-hostinger.sh -y
#
# Структура на сървъра (потребител deploy, без sudo):
#   /home/deploy/accounting/            приложението (.next, package.json, ecosystem.hostinger.config.cjs, .env)
#   /home/deploy/accounting/data/       базите данни на фирмите  (никога не се пипа от скрипта)
#   /home/deploy/accounting/logs/       логове на програмата
#   /home/deploy/accounting/predeploy/  копие на data/ преди всяко качване (последните 10)
#   /etc/apache2/accounting-proxy.conf  proxy https://farfalle.com.de → 127.0.0.1:3040 (включен в vhost-а на Let's Encrypt)
#
# Нужно в ~/.ssh/config:  Host hostinger (User deploy, ключ ~/.ssh/hostingered); за --setup и root@179.198.211.147.
set -euo pipefail

local_root="${0:A:h:h}"
ssh_host="hostinger"
root_host="root@179.198.211.147"
remote_root="/home/deploy/accounting"
domain="farfalle.com.de"
port=3040

cd "$local_root"

if [[ "${1:-}" == "--setup" ]]; then
  print "Еднократна настройка на $root_host…"
  ssh "$root_host" bash -s -- "$remote_root" "$port" "$domain" <<'REMOTE'
set -e
root=$1; port=$2; domain=$3
export DEBIAN_FRONTEND=noninteractive
# Node 22 от NodeSource
if ! node -v 2>/dev/null | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -q nodejs >/dev/null
fi
apt-get install -y -q rsync fonts-dejavu-core fonts-liberation fonts-noto-core >/dev/null
command -v pm2 >/dev/null || npm i -g pm2 --no-fund --no-audit >/dev/null
echo "Node $(node -v), pm2 $(pm2 -v 2>/dev/null | tail -1)"
# системните библиотеки за headless Chrome (бутонът „Изтегли PDF“)
npx -y playwright-core@1.63.0 install-deps chromium >/dev/null 2>&1 && echo "Библиотеките за Chrome са инсталирани"
# папки на приложението
install -d -o deploy -g deploy "$root" "$root/data" "$root/logs"
# pm2 тръгва сам след рестарт на сървъра (като deploy)
env PATH="$PATH:/usr/bin" pm2 startup systemd -u deploy --hp /home/deploy >/dev/null && echo "pm2 автостарт: pm2-deploy.service"
# Apache proxy
a2enmod -q proxy proxy_http headers >/dev/null
cat > /etc/apache2/accounting-proxy.conf <<CONF
# Счетоводството (pm2 "accounting" на потребител deploy). Създадено от tools/deploy-hostinger.sh --setup
ProxyPreserveHost On
ProxyRequests Off
ProxyTimeout 300
RequestHeader set X-Forwarded-Proto "https"
ProxyPass / http://127.0.0.1:$port/
ProxyPassReverse / http://127.0.0.1:$port/
CONF
vhost=/etc/apache2/sites-available/$domain-le-ssl.conf
if ! grep -q accounting-proxy.conf "$vhost"; then
  cp "$vhost" "$vhost.before-accounting"
  sed -i '/^SSLCertificateKeyFile/a Include /etc/apache2/accounting-proxy.conf' "$vhost"
  echo "Proxy е включен в $vhost (старото копие: $vhost.before-accounting)"
fi
apache2ctl configtest && systemctl reload apache2
REMOTE
  exit 0
fi

go=0
[[ "${1:-}" == "-y" ]] && go=1

if (( go )); then
  print "1/4 Build на компютъра…"
  npm run build
fi
[[ -d .next ]] || { print -u2 "Няма .next. Пуснете с -y, за да се направи build."; exit 1; }

opts=(-a --human-readable --itemize-changes --exclude=.DS_Store)
(( go )) || opts+=(-n)

print "2/4 Качване…"
ssh "$ssh_host" "mkdir -p $remote_root/data $remote_root/logs"
rsync "${opts[@]}" --delete --exclude=cache ./.next/ "$ssh_host:$remote_root/.next/" | tail -5 || true
rsync "${opts[@]}" -R -- ./public ./package.json ./package-lock.json ./next.config.mjs ./ecosystem.hostinger.config.cjs ./tools/pdf-setup.sh "$ssh_host:$remote_root/"

if (( ! go )); then print "\nDRY-RUN. Нищо не е качено. Добавете -y за реално качване."; exit 0; fi

print "3/4 .env (само първия път)…"
ssh "$ssh_host" "test -f $remote_root/.env || { printf '# ANTHROPIC_API_KEY=\n# OPENAI_API_KEY=\n# SMTP_HOST=\n# SMTP_PORT=587\n# SMTP_USER=\n# SMTP_PASS=\n# SMTP_FROM=\n# BACKUP_KEY=\n' > $remote_root/.env; chmod 600 $remote_root/.env; echo 'Създаден е $remote_root/.env'; }"

print "4/4 npm ci, браузър за PDF (tools/pdf-setup.sh) и рестарт…"
# копие на данните, докато програмата е спряна; пазят се последните 10
ssh "$ssh_host" "cd $remote_root && npm ci --omit=dev --no-audit --no-fund && (bash tools/pdf-setup.sh || echo 'ВНИМАНИЕ: „Изтегли PDF“ още няма да работи (виж съобщението отгоре). Пуснете --setup като root.') && (pm2 stop accounting >/dev/null 2>&1; true) && mkdir -p predeploy && tar czf predeploy/data-\$(date +%Y%m%d-%H%M%S).tgz --exclude=data/backups data && ls -1t predeploy/data-*.tgz | tail -n +11 | xargs -r rm -f && (pm2 delete accounting >/dev/null 2>&1; true) && pm2 start ecosystem.hostinger.config.cjs && pm2 save"
print "Копие на данните отпреди качването: $remote_root/predeploy/ (връщане: pm2 stop accounting, разархивиране в папката, pm2 start accounting)"
sleep 4
code=$(ssh "$ssh_host" "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$port/api/health" || true)
print "\nКачено. Проверка на сървъра: $code (трябва 200). Отворете https://$domain"
