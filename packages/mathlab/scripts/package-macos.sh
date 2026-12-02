#!/bin/sh
# Build a self-contained, ad-hoc-signed "MathLab Studio.app" and a .dmg (macOS arm64).
# Bundles: engine (esbuild, single ESM file; no cezar code since Phase 1), web UI, skills, Node runtime.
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
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.education</string>
</dict></plist>
PLIST
# Native shell (Swift/Cocoa): Dock icon + menu, opens the UI in Edge, stops the engine on Quit.
xcrun swiftc -O -target arm64-apple-macos13.0 -o "$APP/Contents/MacOS/MathLab Studio" "$HERE/macos/MathLabApp.swift" -framework Cocoa
# App icon from the 1024 px master.
ICONSET="$(mktemp -d)/AppIcon.iconset"; mkdir -p "$ICONSET"
for sz in 16 32 128 256 512; do
  sips -z $sz $sz "$HERE/macos/icon-1024.png" --out "$ICONSET/icon_${sz}x${sz}.png" >/dev/null
  sips -z $((sz*2)) $((sz*2)) "$HERE/macos/icon-1024.png" --out "$ICONSET/icon_${sz}x${sz}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
codesign --force --deep -s - "$APP" >/dev/null 2>&1 || echo "warning: ad-hoc codesign failed"
DMG_SRC="$(mktemp -d)"; cp -R "$APP" "$DMG_SRC/"; ln -s /Applications "$DMG_SRC/Applications"
hdiutil create -quiet -volname "MathLab Studio" -srcfolder "$DMG_SRC" -ov -format UDZO "$OUT/MathLab-Studio-$VERSION-arm64.dmg"
du -sh "$APP" "$OUT/MathLab-Studio-$VERSION-arm64.dmg"
