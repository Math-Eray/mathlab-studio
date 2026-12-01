#!/bin/sh
# Build a self-contained, ad-hoc-signed "MathLab Studio.app" and a .dmg (macOS arm64).
# Bundles: engine (esbuild, single ESM file incl. the cezar runner layer), web UI, skills, Node runtime.
set -eu
HERE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$ROOT/release"
APP="$OUT/MathLab Studio.app"
VERSION="$(node -p "require('$HERE/package.json').version")"
rm -rf "$APP" "$OUT/MathLab-Studio-$VERSION-arm64.dmg"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/app/dist"
( cd "$ROOT" && npm run build -w @mathlab/web >/dev/null )
"$ROOT/node_modules/.bin/esbuild" "$HERE/src/cli.ts" --bundle --platform=node --format=esm --target=node22 \
  --outfile="$APP/Contents/Resources/app/dist/mathlab.mjs" --log-level=warning \
  --banner:js="import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);"
cp -R "$HERE/skills" "$APP/Contents/Resources/app/skills"
cp -R "$ROOT/packages/mathlab-web/dist" "$APP/Contents/Resources/web"
cp "$ROOT/LICENSE" "$ROOT/NOTICE" "$APP/Contents/Resources/"
cp "$(node -p process.execPath)" "$APP/Contents/Resources/node"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>MathLab Studio</string>
  <key>CFBundleDisplayName</key><string>MathLab Studio</string>
  <key>CFBundleIdentifier</key><string>io.github.jelly-raytian.mathlab-studio</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleExecutable</key><string>MathLab Studio</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSArchitecturePriority</key><array><string>arm64</string></array>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
cat > "$APP/Contents/MacOS/MathLab Studio" <<'LAUNCH'
#!/bin/sh
# MathLab Studio launcher: starts the loopback-only engine (if not already up) and opens the UI.
RES="$(cd "$(dirname "$0")/../Resources" && pwd)"
PORT="${MATHLAB_PORT:-4747}"
LOGDIR="$HOME/.mathlab/logs"; mkdir -p "$LOGDIR"
# GUI apps get a minimal PATH; take the user's login-shell PATH so the official CLIs (claude, codex, uv, lean) resolve.
# (macOS has no \`timeout\`; run the login shell in the background and give it 5 s.)
TMP_PATH_FILE="$(mktemp)"; ( /bin/zsh -ilc 'printf %s "$PATH"' >"$TMP_PATH_FILE" 2>/dev/null & p=$!; ( sleep 5; kill $p 2>/dev/null ) & wait $p 2>/dev/null ) ; USER_PATH="$(cat "$TMP_PATH_FILE" 2>/dev/null)"; rm -f "$TMP_PATH_FILE"
NVM_BINS="$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | sort -r | tr '\n' ':')"
export PATH="${USER_PATH:+$USER_PATH:}${NVM_BINS}$HOME/.local/bin:$HOME/.claude/local:$HOME/.elan/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
export MATHLAB_WEB_DIR="$RES/web"
if ! /usr/bin/curl -fsS "http://127.0.0.1:$PORT/api/v1/health" >/dev/null 2>&1; then
  nohup "$RES/node" --no-warnings "$RES/app/dist/mathlab.mjs" serve --port "$PORT" >>"$LOGDIR/server.log" 2>&1 &
  i=0; while [ $i -lt 50 ] && ! /usr/bin/curl -fsS "http://127.0.0.1:$PORT/api/v1/health" >/dev/null 2>&1; do sleep 0.2; i=$((i+1)); done
fi
URL="http://127.0.0.1:$PORT/"
if [ -d "/Applications/Microsoft Edge.app" ]; then open -na "Microsoft Edge" --args --app="$URL" --user-data-dir="$HOME/.mathlab/edge-app-profile";
elif [ -d "/Applications/Google Chrome.app" ]; then open -na "Google Chrome" --args --app="$URL" --user-data-dir="$HOME/.mathlab/chrome-app-profile";
else open "$URL"; fi
LAUNCH
chmod +x "$APP/Contents/MacOS/MathLab Studio"
codesign --force --deep -s - "$APP" >/dev/null 2>&1 || echo "warning: ad-hoc codesign failed"
hdiutil create -quiet -volname "MathLab Studio" -srcfolder "$APP" -ov -format UDZO "$OUT/MathLab-Studio-$VERSION-arm64.dmg"
du -sh "$APP" "$OUT/MathLab-Studio-$VERSION-arm64.dmg"
