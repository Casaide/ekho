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
  node scripts/build.cjs app.ts \
    --host linux-x64 \
    --runtime bare-native/runtime \
    --defer bare-navigation-android \
    --defer bare-notifications-android \
    --defer bare-foreground-service-android \
    --defer bare-capabilities-android \
    --defer bare-hold-touch-android \
    --defer bare-open-url-android \
    --defer bare-notifications-darwin \
    --defer bare-open-url-darwin \
    --defer bare-pick-image-android \
    --defer bare-secret-lock-android \
    --defer bare-files-android \
    --defer bare-play-update-android \
    --defer bare-unifiedpush-android \
    --defer bare-pick-image-darwin \
    --defer bare-pick-file-darwin \
    --defer bare-voice-android \
    --defer bare-voice-darwin \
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

# Every state at once, each in its own home and display, so the wait is
# paid once rather than once per state.
runs=$(mktemp -d)
display=100
# Whatever happens, no ekho or X server is left running.
stop() {
  for home in "$runs"/*; do
    [ -f "$home/pid" ] || continue
    pid=$(cat "$home/pid")
    pkill -P "$pid" 2> /dev/null || true
    kill "$pid" 2> /dev/null || true
    wait "$pid" 2> /dev/null || true
  done
  rm -rf "$states" "$runs"
}
trap stop EXIT
trap 'exit 1' INT TERM
for state in "$states"/*; do
  name=$(basename "$state")
  home="$runs/$name"
  mkdir -p "$home/.ekho"
  case $name in
    none) ;;
    # What's written about files, beside a state that's fine.
    files-*)
      cp "$states/current.json" "$home/.ekho/state.json"
      mkdir -p "$home/.ekho/files"
      cp "$state" "$home/.ekho/files/files.json"
      ;;
    # Notes, beside a state that's fine.
    notes-*)
      cp "$states/current.json" "$home/.ekho/state.json"
      cp "$state" "$home/.ekho/notes.json"
      ;;
    *) cp "$state" "$home/.ekho/state.json" ;;
  esac
  # A display each, named: two `xvfb-run -a` started together can pick the same.
  display=$((display + 1))
  # No shared session bus either: GTK makes one app of every ekho on it, so
  # all but the first hand over to it and exit.
  HOME=$home DBUS_SESSION_BUS_ADDRESS=disabled: xvfb-run -n $display "$app" > "$home/out.txt" 2>&1 &
  echo $! > "$home/pid"
done
# Until each has said it finished starting (app.ts) or died,
# then a few seconds more for anything that fails just after.
started() { grep -q 'ekho: started' "$1/out.txt" 2> /dev/null; }
for _ in $(seq "${BOOT_WAIT:-90}"); do
  waiting=0
  for home in "$runs"/*; do
    started "$home" || ! kill -0 "$(cat "$home/pid")" 2> /dev/null || waiting=1
  done
  [ "$waiting" = 0 ] && break
  sleep 1
done
sleep 5

failed=0
for home in "$runs"/*; do
  name=$(basename "$home")
  pid=$(cat "$home/pid")
  errors="$home/.ekho/errors.log"
  bad=0
  if ! kill -0 "$pid" 2> /dev/null; then
    echo "FAIL $name: ekho exited on start"
    bad=1
  elif ! started "$home"; then
    echo "FAIL $name: ekho didn't finish starting"
    bad=1
  elif grep -q 'uncaught:' "$errors" 2> /dev/null; then
    echo "FAIL $name: an error got past the feature that threw it"
    bad=1
  else
    echo "ok   $name"
    grep 'start: ' "$errors" 2> /dev/null | sed 's/^/       /' || true
  fi
  if [ "$bad" = 1 ]; then
    failed=1
    tail -n 40 "$errors" "$home/out.txt" 2> /dev/null | sed 's/^/       /'
  fi
done
exit $failed
