// pm2 на новия сървър (Hostinger VPS, потребител deploy): приложението слуша само локално,
// Apache го препраща от https://farfalle.com.de. Качва се от tools/deploy-hostinger.sh.
const root = '/home/deploy/accounting';
module.exports = {
  apps: [{
    name: 'accounting',
    cwd: root,
    script: 'node_modules/next/dist/bin/next',
    args: 'start -H 127.0.0.1 -p 3040',
    // винаги един процес: вградената база не понася два едновременно
    instances: 1,
    exec_mode: 'fork',
    kill_timeout: 10000,
    // ключовете (ANTHROPIC_API_KEY, SMTP_*, BACKUP_KEY) са в ${root}/.env и се четат от Next при старт
    env: {
      NODE_ENV: 'production',
      PORT: 3040,
      DATA_DIR: `${root}/data`,
      LOG_DIR: `${root}/logs`,
      COOKIE_SECURE: '1',
      APP_URL: 'https://farfalle.com.de',
    },
    max_memory_restart: '1500M',
    time: true,
  }],
};
