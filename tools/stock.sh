#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
S=${AMNI_SCIENT:-$HOME/ai/Web/Amni-Scient-Site/amni-scient-luke}
[ -f "$S/tools/build-characters.py" ] || S="$HOME/ai/Web/Amni-Scient-Site/amni-scient-site"
B="$S/tools/build-characters.py"
[ -f "$B" ] || { echo "needs the Amni-CAD character builder: set AMNI_SCIENT to an Amni-Scient checkout"; exit 2; }
${PY:-.venv/bin/python} -I "$B" web/models art/holo.json art/dex.json
mkdir -p .stock/review;for id in holo dex;do node tools/review.mjs web/models/$id.glb .stock/review/$id.png;done
