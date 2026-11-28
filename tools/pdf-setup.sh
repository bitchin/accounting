#!/bin/bash
# Подготовка на сървъра за бутона „Изтегли PDF“ — БЕЗ root и без yum/apt.
#
#   cd ~/farfalle.com.de && bash tools/pdf-setup.sh
#
# 1) Сваля „Chrome Headless Shell“ (браузър без прозорец, ~100 MB сваляне, ~250 MB на диска)
#    в ~/.cache/ms-playwright — точно версията, която playwright-core в package.json очаква.
# 2) Проверява дали на сървъра има всички системни библиотеки, които браузърът ползва.
# 3) Прави пробен PDF на кирилица.
# Скриптът може да се пуска многократно: ако браузърът вече е свален, само проверява.
# Пуска се автоматично и от tools/deploy-farfalle.sh.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

[ -f node_modules/playwright-core/cli.js ] || { echo "Няма node_modules/playwright-core. Първо: npm ci --omit=dev"; exit 1; }

echo "PDF 1/3 Сваляне на браузъра (ако още го няма)…"
if ! node node_modules/playwright-core/cli.js install --only-shell chromium --no-progress 2>&1 | tail -3; then
  echo "PDF: свалянето не стана. Сървърът трябва да има достъп до https://cdn.playwright.dev"; exit 1
fi

bin=$(ls -d "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell 2>/dev/null | sort -V | tail -1)
[ -n "$bin" ] || { echo "PDF: не намирам сваления браузър в ~/.cache/ms-playwright"; exit 1; }
echo "Браузър: $bin"

echo "PDF 2/3 Проверка на системните библиотеки…"
[ -d pdf-libs ] && export LD_LIBRARY_PATH="$PWD/pdf-libs${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
real="$bin"; [ -f "$bin.real" ] && real="$bin.real"
missing=$(ldd "$real" 2>/dev/null | awk '/not found/ {print $1}' | sort -u)
if [ -n "$missing" ]; then
  echo "ЛИПСВАТ библиотеки (без тях PDF не може да се създаде):"
  echo "$missing" | sed 's/^/   - /'
  echo
  echo "Решение: пратете този списък на поддръжката на хостинга с молба да инсталират"
  echo "пакетите за headless Chrome (nss, atk, at-spi2-atk, libxkbcommon, mesa-libgbm, alsa-lib, libXcomposite,"
  echo "libXdamage, libXrandr, cups-libs, pango). Или сложете .so файловете в $PWD/pdf-libs/ — програмата ги ползва сама."
  exit 2
fi
echo "Всички библиотеки са налице."

echo "PDF 3/3 Пробен PDF…"
LD_LIBRARY_PATH="${LD_LIBRARY_PATH:-}" node -e '
const { chromium } = require("playwright-core");
(async () => {
  const b = await chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-zygote"], timeout: 20000 });
  const p = await b.newPage();
  await p.setContent("<meta charset=utf-8><h1>Проба: Трудов договор № 0001</h1><p>Кирилица, числа 1 234,56 лв.</p>");
  const pdf = await p.pdf({ format: "A4" });
  await b.close();
  if (pdf.length < 1000) throw new Error("празен PDF");
  console.log("Пробният PDF е наред (" + Math.round(pdf.length / 1024) + " KB). Бутоните „Изтегли PDF“ ще работят след рестарт на програмата.");
})().catch((e) => { console.error("Браузърът не стартира: " + String(e.message).split("\n").slice(0, 6).join("\n")); process.exit(3); });
'
