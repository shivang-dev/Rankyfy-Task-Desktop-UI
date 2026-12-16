#!/bin/bash
# Copies the app out of the .dmg, checks its signature and both processor
# versions, then opens it.
set -euo pipefail
dmg=$(ls src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg)
mount=$(mktemp -d)
work=$(mktemp -d)
hdiutil attach "$dmg" -nobrowse -readonly -mountpoint "$mount"
cp -R "$mount/Rankyfy Task.app" "$work/"
hdiutil detach "$mount"
app="$work/Rankyfy Task.app"
codesign --verify --deep --strict --verbose=2 "$app"
codesign -d --entitlements - "$app" 2>&1 | grep -q audio-input
lipo "$app/Contents/MacOS/taskmanagement" -verify_arch arm64 x86_64
"$app/Contents/MacOS/taskmanagement" &
pid=$!
sleep 15
kill -0 "$pid" || { echo "The app closed by itself"; exit 1; }
kill "$pid"
echo "The app opened and kept running"
