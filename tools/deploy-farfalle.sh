#!/bin/zsh
# Качване на счетоводството към https://farfalle.com.de (сървър pokemebg, Node + pm2, Apache proxy).
# ВНИМАНИЕ: farfalle.com.de вече е на Hostinger. За качване ползвайте tools/deploy-hostinger.sh; този скрипт е за стария сървър.
#
#   zsh tools/deploy-farfalle.sh        dry-run: само показва какво ще се качи
#   zsh tools/deploy-farfalle.sh -y     build тук, качване, npm ci и рестарт на сървъра
#
# Структура на сървъра:
#   ~/farfalle.com.de/              приложението (.next, package.json, ecosystem.config.cjs, .env)
#   ~/farfalle.com.de/data/         базите данни на фирмите  (никога не се пипа)
#   ~/farfalle.com.de/logs/         логове
#   ~/farfalle.com.de/public_html/  само .htaccess с proxy към 127.0.0.1:3040 (document root на домейна)
set -euo pipefail

local_root="${0:A:h:h}"
ssh_host="project-prod"
remote_root="/home/pokemebg/farfalle.com.de"
port=3040

cd "$local_root"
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
ssh "$ssh_host" "mkdir -p $remote_root/data $remote_root/logs $remote_root/public_html" 2>&1 | grep -v '^\*\*' || true
(( go )) && ssh "$ssh_host" "rm -f $remote_root/next.config.ts" 2>&1 | grep -v '^\*\*' || true
rsync "${opts[@]}" --delete --exclude=cache ./.next/ "$ssh_host:$remote_root/.next/" 2>&1 | grep -v '^\*\*' | tail -5 || true
rsync "${opts[@]}" -R -- ./public ./package.json ./package-lock.json ./next.config.mjs ./ecosystem.config.cjs ./tools/pdf-setup.sh "$ssh_host:$remote_root/" 2>&1 | grep -v '^\*\*' || true

if (( ! go )); then print "\nDRY-RUN. Нищо не е качено. Добавете -y за реално качване."; exit 0; fi

print "3/4 Настройка на сървъра (само първия път)…"
{ ssh "$ssh_host" bash -s -- "$remote_root" "$port" <<'REMOTE'
set -e
root=$1; port=$2
node -e 'const [a,b]=process.versions.node.split(".").map(Number); if (a<18||(a===18&&b<18)) {console.error("Нужен е Node 18.18 или по-нов, има "+process.version); process.exit(1)}'
# .env за ключове и поща: създава се веднъж и остава (ключовете за AI може да се въведат и от Настройки)
if [ ! -f "$root/.env" ]; then
  printf '# ANTHROPIC_API_KEY=\n# OPENAI_API_KEY=\n# SMTP_HOST=\n# SMTP_PORT=587\n# SMTP_USER=\n# SMTP_PASS=\n# SMTP_FROM=\n# BACKUP_KEY=\n' > "$root/.env"
  chmod 600 "$root/.env"; echo "Създаден е $root/.env"
fi
# Apache proxy: копие на правилото от GWB с друг порт; старият .htaccess се пази
ht="$root/public_html/.htaccess"
if ! grep -q "127.0.0.1:$port" "$ht" 2>/dev/null; then
  [ -f "$ht" ] && cp "$ht" "$ht.before-accounting" && echo "Старият .htaccess е запазен като .htaccess.before-accounting"
  if [ -f "$HOME/GWB/public_html/.htaccess" ] && grep -q "127.0.0.1:3020" "$HOME/GWB/public_html/.htaccess"; then
    sed "s/127.0.0.1:3020/127.0.0.1:$port/g" "$HOME/GWB/public_html/.htaccess" > "$ht"
  else
    cat > "$ht" <<HT
DirectoryIndex disabled
RewriteEngine On
RewriteCond %{HTTPS} off
RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
RewriteRule ^(.*)$ http://127.0.0.1:$port/\$1 [P,L]
HT
  fi
  echo "Proxy правилото е в $ht"
fi
# без това Apache праща / като /index.php
grep -q 'DirectoryIndex disabled' "$ht" || sed -i '1i DirectoryIndex disabled' "$ht"
REMOTE
} 2>&1 | grep -v '^\*\*' || true

print "4/4 npm ci, браузър за PDF (tools/pdf-setup.sh) и рестарт…"
# копие на данните, докато програмата е спряна (базите не се променят по време на копирането); пазят се последните 10
ssh "$ssh_host" "cd $remote_root && npm ci --omit=dev --no-audit --no-fund && (bash tools/pdf-setup.sh || echo 'ВНИМАНИЕ: „Изтегли PDF“ още няма да работи на сървъра (виж съобщението отгоре). Печатът от браузъра работи.') && (pm2 stop accounting >/dev/null 2>&1; true) && mkdir -p predeploy && tar czf predeploy/data-\$(date +%Y%m%d-%H%M%S).tgz --exclude=data/backups data && ls -1t predeploy/data-*.tgz | tail -n +11 | xargs -r rm -f && (pm2 delete accounting >/dev/null 2>&1; true) && pm2 start ecosystem.config.cjs && pm2 save" 2>&1 | grep -v '^\*\*' || true
print "Копие на данните отпреди качването: $remote_root/predeploy/ (връщане: pm2 stop accounting, разархивиране в папката, pm2 start accounting)"
sleep 4
code=$(ssh "$ssh_host" "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$port/api/health" || true)
print "\nКачено. Проверка на сървъра: $code (трябва 200). Отворете https://farfalle.com.de"
