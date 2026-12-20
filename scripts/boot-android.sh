#!/bin/sh
# ekho must never die on start: on a running emulator, install the APK and
# start it with each saved state in test/boot/ (none, current, old, damaged,
# wrong types), and fail if it exits or an error gets past the feature that
# threw it (errors.log, the app's own). A feature that can't start is
# allowed: it's said in a banner and the rest runs.
#
#   sh scripts/boot-android.sh build/ekho.apk
# Needs adb and an emulator image that allows `adb root` (google_apis).
set -e

apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
wait=${BOOT_WAIT:-30}

adb root > /dev/null
adb wait-for-device
adb install -r "$apk"

states=$(mktemp -d)
: > "$states/none"
python3 scripts/demo-state.py > "$states/current.json"
python3 scripts/demo-state.py --first-run > "$states/first-run.json"
cp test/boot/* "$states/"
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')

failed=0
for state in "$states"/*; do
  name=$(basename "$state")
  adb shell am force-stop $app
  adb shell rm -rf "$files"
  adb shell mkdir -p "$files"
  [ "$name" = none ] || adb push "$state" "$files/state.json" > /dev/null
  adb shell chown -R "$uid:$uid" "$files"
  adb shell restorecon -R "$files" 2> /dev/null || true
  adb logcat -c
  adb shell monkey -p $app -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
  sleep "$wait"
  errors=$(adb shell cat "$files/errors.log" 2> /dev/null | tr -d '\r' || true)
  if [ -z "$(adb shell pidof $app | tr -d '\r')" ]; then
    echo "FAIL $name: ekho died on start"
    adb logcat -d -b crash | tail -40
    adb logcat -d | grep -E 'FATAL|Abort message|DEBUG|AndroidRuntime' | tail -40 || true
    failed=1
  elif printf '%s\n' "$errors" | grep -q 'uncaught:'; then
    echo "FAIL $name: an error got past the feature that threw it"
    printf '%s\n' "$errors" | tail -30
    failed=1
  else
    echo "ok   $name"
    printf '%s\n' "$errors" | grep 'start: ' | sed 's/^/       /' || true
  fi
done
adb shell am force-stop $app
rm -rf "$states"
exit $failed
