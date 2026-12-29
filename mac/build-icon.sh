#!/bin/sh
# Invoked from the project root in both checkouts and release snapshots.
set -eu
mkdir -p target dist/Rillmark.iconset
cache=$(cd target && pwd -P)
stamp="$cache/rillmark-icon.sha256"
icon=$1
if [ -s "$icon" ] && [ -f "$stamp" ] && shasum -a 256 mac/mark.svg mac/icon.swift "$icon" | cmp -s - "$stamp"; then
    exit 0
fi
swift -module-cache-path "$cache/swift-cache" mac/icon.swift
iconutil -c icns -o "$icon" dist/Rillmark.iconset
test -s "$icon"
shasum -a 256 mac/mark.svg mac/icon.swift "$icon" > "$stamp"
