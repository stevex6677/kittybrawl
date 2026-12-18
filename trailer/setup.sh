#!/bin/zsh
# One-time setup: installs ffmpeg, playwright-core, the caption fonts and a headless Chromium into $KB_TMP.
set -e
KB=${KB_TMP:-/private/tmp/kb-trailer}
mkdir -p $KB/{tools,clips,audio,out,prev,stills}
cp ${0:a:h}/tools/package.json $KB/tools/
cd $KB/tools && npm install --no-audit --no-fund
# Own browser folder: installing into Playwright's shared cache garbage-collects builds other projects may use.
PLAYWRIGHT_BROWSERS_PATH=$KB/browsers npx playwright-core install chromium-headless-shell
echo "ready: $KB"
