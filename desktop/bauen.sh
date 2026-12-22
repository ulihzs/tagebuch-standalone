#!/bin/sh
# Baut die portable Desktop-Version (Windows + Linux). Voraussetzung: Node.js.
set -e
cd "$(dirname "$0")"
rm -rf resources
cp -r ../app resources
rm -f resources/sw.js
npx -y @neutralinojs/neu update
npx -y @neutralinojs/neu build --release
echo
echo "Fertig. Die portablen Programme liegen im Ordner dist/tagebuch."
