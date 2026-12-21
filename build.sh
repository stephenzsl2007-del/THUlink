#!/bin/bash
set -eu
cd "$(dirname "$0")"
export CLANG_MODULE_CACHE_PATH="$PWD/build/ModuleCache"
export SWIFT_MODULECACHE_PATH="$PWD/build/ModuleCache"
DEST="${1:-build}"
APP="$DEST/THUlink.app"
mkdir -p "$APP/Contents/"{MacOS,Resources} build
cp Info.plist "$APP/Contents/"
ditto Web "$APP/Contents/Resources/Web"
# Use exactly the same text conversion in the two isolated WebKit calls and in
# the local interface, without loading scripts from a remote page.
for script in reader actions; do
  cat Web/school-text.js Sources/attachments.js Sources/seat-row.js "Sources/$script.js" > "$APP/Contents/Resources/$script.js"
done
cat Sources/images.js >> "$APP/Contents/Resources/reader.js"
cat Web/academic.js >> "$APP/Contents/Resources/reader.js"
LOGO="Web/tsinghua-cards.svg"
if [ ! -f build/Icon.icns ] || [ Sources/Icon.swift -nt build/Icon.icns ] || [ "$LOGO" -nt build/Icon.icns ]; then
  mkdir -p build/Icon.iconset
  swift Sources/Icon.swift "$LOGO" build/Icon.iconset
  iconutil -c icns build/Icon.iconset -o build/Icon.icns
fi
cat Sources/seat-row.js Sources/direct.js > "$APP/Contents/Resources/direct.js"
cp build/Icon.icns Sources/learn-calendar.js Sources/hall-reader.js "$APP/Contents/Resources/"
FLAGS="-O"
if [ "${DEBUG:-0}" = 1 ]; then FLAGS="-D DEBUG Tests/LoginChecks.swift Tests/PortalChecks.swift Tests/StudyChecks.swift Tests/DirectChecks.swift Tests/MapChecks.swift"; fi
swiftc -swift-version 5 -target "$(uname -m)-apple-macosx14.0" $FLAGS Sources/main.swift Sources/SchoolLogin.swift Sources/LoginSheet.swift Sources/PortalLogin.swift Sources/Direct.swift Sources/Portal.swift Sources/Sync.swift Sources/Services.swift Sources/Hall.swift Sources/PublicLibrary.swift Sources/Study.swift Sources/Attachments.swift Sources/Transfer.swift Sources/Submission.swift -o "$APP/Contents/MacOS/THUlink"
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"
echo "$APP"
