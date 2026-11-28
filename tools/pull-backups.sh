#!/bin/zsh
# Сваля архивите от сървъра на този компютър (копие извън сървъра).
#
#   zsh tools/pull-backups.sh               в ~/Documents/Accounting-backups
#   zsh tools/pull-backups.sh <папка>       в друга папка (напр. в iCloud Drive)
#
# Сваля само новите файлове и нищо не трие. Пуснете го веднъж седмично или го добавете в crontab:
#   0 9 * * * /bin/zsh ~/Downloads/Projects/Accounting/tools/pull-backups.sh >> ~/Documents/Accounting-backups/pull.log 2>&1
set -euo pipefail
ssh_host="project-prod"
remote_root="/home/pokemebg/farfalle.com.de"
dest="${1:-$HOME/Documents/Accounting-backups}"
mkdir -p "$dest/daily" "$dest/predeploy"
rsync -a --human-readable "$ssh_host:$remote_root/data/backups/" "$dest/daily/" 2>&1 | grep -v '^\*\*' || true
rsync -a --human-readable "$ssh_host:$remote_root/predeploy/" "$dest/predeploy/" 2>&1 | grep -v '^\*\*' || true
st=$(ssh "$ssh_host" "cat $remote_root/data/backups/status.json 2>/dev/null" 2>/dev/null | grep -v '^\*\*' || true)
print "Готово: $dest"
[[ -n "$st" ]] && print "Последен нощен архив на сървъра: $st"
