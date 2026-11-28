# Качване в облака

Програмата се пуска като един контейнер. Всички данни (базите на фирмите, архивите, дневникът на грешките) са в томa `/data`.

1. Наемете малък Linux сървър (2 GB RAM стигат), например в Hetzner, DigitalOcean или при български хостинг с Docker.
2. Насочете домейна (например `schetovodstvo.firma.bg`) към IP адреса на сървъра.
3. На сървъра: `git clone` на проекта, после `cp deploy/env.example deploy/.env` и попълнете стойностите.
4. `docker compose -f deploy/docker-compose.yml up -d`. Caddy издава HTTPS сертификат автоматично.
5. Отворете адреса и създайте първия потребител.

Проверка: `https://<домейн>/api/health` връща `{"ok":true}`.

Архив: томът `accounting-data` трябва да се копира редовно извън сървъра (например нощно с `docker run --rm -v accounting-data:/d alpine tar czf - /d > backup.tgz`). Програмата също прави дневни копия в `/data/backups`.
