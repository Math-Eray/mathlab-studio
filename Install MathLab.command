#!/bin/sh
# Double-click in Finder: install MathLab Studio from this folder, rebuild the app, check the connections.
set -eu
cd "$(cd "$(dirname "$0")" && pwd)"
for d in /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin" "$HOME/.cargo/bin" "$HOME/.elan/bin"; do [ -d "$d" ] && PATH="$d:$PATH"; done
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true; fi
export PATH
step() { printf '\n\033[1m== %s ==\033[0m\n' "$1"; }
command -v node >/dev/null 2>&1 || { echo "Node.js 20+ is required: brew install node"; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || { echo "Node.js 20+ is required."; exit 1; }

# uv runs the sandboxed SymPy tool (counterexample checks); the tests and real research need it.
if ! command -v uv >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then step "0/5 Install uv (SymPy tool) with Homebrew"; brew install uv
  else echo "uv is required for the SymPy tool. Install it (https://docs.astral.sh/uv/ or: brew install uv), then double-click this file again."; exit 1; fi
fi

step "1/5 Install dependencies"
npm ci --no-audit --no-fund
# The SymPy sandbox runs uv offline: cache the pinned Python + SymPy/mpmath/Z3 once (needs network).
echo "Preparing the SymPy tool (first time downloads Python 3.12 and SymPy)…"
(cd packages/mathlab && node --no-warnings --import tsx -e "import('./src/tools/python.ts').then((m) => m.provisionPython()).then((v) => console.log('SymPy', v, 'ready'))")
step "2/5 Run the tests"
npm run test:mathlab
step "3/5 Build the app"
if ! xcrun --find swiftc >/dev/null 2>&1; then echo "Xcode Command Line Tools are needed to build the app: run  xcode-select --install  then double-click this file again."; exit 1; fi
sh packages/mathlab/scripts/package-macos.sh
step "4/5 Install to /Applications"
if [ -d "/Applications/MathLab Studio.app" ]; then
  OLD="$HOME/.Trash/MathLab Studio (previous $(date +%Y%m%d-%H%M%S)).app"
  mv "/Applications/MathLab Studio.app" "$OLD" && echo "Previous version moved to the Trash."
fi
cp -R "release/MathLab Studio.app" /Applications/
step "5/5 Connections (Claude / Gemini / Muse)"
npm run -s mathlab -- providers 2>&1 | grep -E "^■ (claude-cli|antigravity-cli|muse-email)" -A2 || true
echo
echo "Done. Your data and connections in ~/.mathlab are kept. Starting MathLab Studio…"
open "/Applications/MathLab Studio.app"
