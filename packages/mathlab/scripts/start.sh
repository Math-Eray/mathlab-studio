#!/bin/sh
# One-click start for MathLab Studio from source: install/build only when needed, start the loopback
# server, open the UI in the browser. Ctrl-C (or closing the window) pauses running research cleanly.
#   sh packages/mathlab/scripts/start.sh        or double-click "Start MathLab.command" in Finder
#   MATHLAB_PORT=4848 … to use another port
set -eu
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
PORT="${MATHLAB_PORT:-4747}"
URL="http://127.0.0.1:$PORT"

# Finder starts .command files with a minimal PATH: pick up Homebrew and nvm installations of Node.
for d in /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin" "$HOME/.cargo/bin" "$HOME/.elan/bin"; do [ -d "$d" ] && PATH="$d:$PATH"; done
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true; fi
export PATH
command -v node >/dev/null 2>&1 || { echo "Node.js 20+ is required (https://nodejs.org or: brew install node)."; exit 1; }
MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$MAJOR" -ge 20 ] || { echo "Node.js $MAJOR found; MathLab needs 20 or newer."; exit 1; }

open_ui() {
  if [ "$(uname)" = "Darwin" ]; then
    if [ -d "/Applications/Microsoft Edge.app" ]; then open -a "Microsoft Edge" "$URL"; else open "$URL"; fi
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1 &
  else echo "Open $URL in your browser."; fi
}

# Already running? Just open the UI.
if curl -fsS -o /dev/null "$URL/api/v1/settings" 2>/dev/null; then echo "MathLab Studio is already running at $URL"; open_ui; exit 0; fi

# Dependencies: only when missing or the lockfile changed.
if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "Installing dependencies (npm ci)…"; npm ci --no-audit --no-fund
fi
# Web UI: only when it was never built or its sources are newer than the build.
DIST=packages/mathlab-web/dist/index.html
if [ ! -f "$DIST" ] || [ -n "$(find packages/mathlab-web/src packages/mathlab-web/index.html -newer "$DIST" -print -quit 2>/dev/null)" ]; then
  echo "Building the UI…"; npm run -s build:mathlab-web
fi

# Open the browser once the server answers (up to ~30 s), in the background.
( i=0; while [ $i -lt 60 ]; do if curl -fsS -o /dev/null "$URL/api/v1/settings" 2>/dev/null; then open_ui; exit 0; fi; i=$((i+1)); sleep 0.5; done; echo "The server did not answer at $URL." ) &

echo "Starting MathLab Studio at $URL (Ctrl-C to stop; running research is paused and can be resumed)."
exec npm run -s mathlab -- serve --port "$PORT"
