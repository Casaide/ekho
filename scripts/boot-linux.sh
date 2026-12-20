#!/bin/sh
# ekho must never die on start: boot the Linux build with each saved state
# in test/boot/ (none, current, old, damaged, wrong types), and fail if it
# exits or shows the crash screen's error. A feature that can't start is
# allowed: it's said in a banner and the rest runs.
#
#   sh scripts/boot-linux.sh [app]   # default: build it first, as Screens does
# Needs Linux with libwebkitgtk-6.0-4 and xvfb, after npm install.
set -e

app=$1
if [ -z "$app" ]; then
  npx bare-build app.ts \
    --host linux-x64 \
    --runtime bare-native/runtime \
    --defer bare-navigation-android \
    --defer bare-notifications-android \
    --defer bare-foreground-service-android \
    --defer bare-open-url-android \
    --defer bare-notifications-darwin \
    --defer bare-open-url-darwin \
    --defer bare-pick-image-android \
    --defer bare-unifiedpush-android \
    --defer bare-pick-image-darwin \
    --name ekho \
    --identifier casa.cassidy.ekho \
    --out build/linux
  app=$PWD/build/linux/ekho.AppDir/usr/bin/ekho
fi

states=$(mktemp -d)
: > "$states/none"
python3 scripts/demo-state.py > "$states/current.json"
python3 scripts/demo-state.py --first-run > "$states/first-run.json"
cp test/boot/* "$states/"

failed=0
for state in "$states"/*; do
  name=$(basename "$state")
  home=$(mktemp -d)
  mkdir -p "$home/.ekho"
  [ "$name" = none ] || cp "$state" "$home/.ekho/state.json"
  out="$home/out.txt"
  errors="$home/.ekho/errors.log"
  HOME=$home xvfb-run -a "$app" > "$out" 2>&1 &
  pid=$!
  sleep "${BOOT_WAIT:-15}"
  if ! kill -0 $pid 2> /dev/null; then
    echo "FAIL $name: ekho exited on start"
    failed=1
  elif grep -q 'uncaught:' "$errors" 2> /dev/null; then
    echo "FAIL $name: an error got past the feature that threw it"
    failed=1
  else
    echo "ok   $name"
    grep 'start: ' "$errors" 2> /dev/null | sed 's/^/       /' || true
  fi
  if [ "$failed" = 1 ] && [ -z "$shown" ]; then
    shown=1
    tail -40 "$errors" "$out" 2> /dev/null | sed 's/^/       /'
  fi
  pkill -P $pid 2> /dev/null || true
  kill $pid 2> /dev/null || true
  wait $pid 2> /dev/null || true
  rm -rf "$home"
done
rm -rf "$states"
exit $failed
