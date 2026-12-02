#!/bin/sh
# MathLab workspace demo (Phase 6): a SEPARATE home (~/.mathlab-demo) with mock-labelled data, served on port 4748.
# Your real studies in ~/.mathlab are not touched. Stop with Ctrl-C; delete ~/.mathlab-demo to remove the demo.
set -e
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$ROOT"
DEMO="${MATHLAB_DEMO_HOME:-$HOME/.mathlab-demo}"
if [ ! -f "$DEMO/DEMO.txt" ]; then mkdir -p "$DEMO"; node --no-warnings --import tsx packages/mathlab/scripts/demo-seed.ts "$DEMO"; fi
[ -d packages/mathlab-web/dist ] || npm run -s build:mathlab-web
echo "Demo (mock data) on http://127.0.0.1:4748"
MATHLAB_HOME="$DEMO" exec npm run -s mathlab -- serve --port 4748
