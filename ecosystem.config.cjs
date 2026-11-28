// pm2 на сървъра (pokemebg): приложението слуша само локално, Apache го препраща от farfalle.com.de
const root = '/home/pokemebg/farfalle.com.de';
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
    env: {
      NODE_ENV: 'production',
      PORT: 3040,
      DATA_DIR: `${root}/data`,      // базите данни на фирмите (извън public_html)
      LOG_DIR: `${root}/logs`,
      COOKIE_SECURE: '1',
      APP_URL: 'https://farfalle.com.de',
    },
    max_memory_restart: '700M',
    time: true,
  }],
};
