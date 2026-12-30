#!/bin/sh
# ekho must never die on start: on a running emulator, install the APK and
# start it with each saved state in test/boot/ (none, current, old, damaged,
# wrong types), and fail if it exits or an error gets past the feature that
# threw it (errors.log, the app's own). A feature that can't start is
# allowed: it's said in a banner and the rest runs.
#
#   sh scripts/boot-android.sh build/ekho.apk
# With ONLY="none current" only those states, for a quick check.
# Needs adb and an emulator image that allows `adb root` (google_apis).
set -e

apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
prefs=/data/data/$app/shared_prefs
wait=${BOOT_WAIT:-45}

adb root > /dev/null
# adbd restarts as root: wait until it answers as root.
for _ in $(seq 30); do
  [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
  sleep 1
done
abis=$(adb shell getprop ro.product.cpu.abilist | tr -d '\r')
echo "emulator ABIs: $abis"
case $abis in
  *arm64-v8a*) ;;
  *) echo "FAIL: this emulator can't run arm64 apps" && exit 1 ;;
esac
adb install -r "$apk"
# As a set-up user has them. Refused permissions are a case of their own,
# not yet covered here.
for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
  adb shell pm grant $app android.permission.$permission
done

states=$(mktemp -d)
: > "$states/none"
python3 scripts/demo-state.py > "$states/current.json"
python3 scripts/demo-state.py --first-run > "$states/first-run.json"
cp test/boot/* "$states/"
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')

for name in $ONLY; do
  ls "$states" | sed 's/\..*//' | grep -qx -- "$name" || { echo "FAIL: no saved state called $name" && exit 1; }
done

failed=0
for state in "$states"/*; do
  name=$(basename "$state")
  case " $ONLY " in
    "  " | *" ${name%.*} "*) ;;
    *) continue ;;
  esac
  adb shell am force-stop $app
  # Gone before its files are swapped, so the next start is a fresh one.
  for _ in $(seq 20); do
    [ -z "$(adb shell pidof $app | tr -d '\r')" ] && break
    sleep 1
  done
  adb shell rm -rf "$files"
  adb shell mkdir -p "$files"
  case $name in
    none) ;;
    # Notes, and what's written about files, beside a state that's fine.
    notes-*)
      adb push "$states/current.json" "$files/state.json" > /dev/null
      adb push "$state" "$files/notes.json" > /dev/null
      ;;
    files-*)
      adb push "$states/current.json" "$files/state.json" > /dev/null
      adb shell mkdir -p "$files/files"
      adb push "$state" "$files/files/files.json" > /dev/null
      ;;
    *) adb push "$state" "$files/state.json" > /dev/null ;;
  esac
  # Addons' own settings for this state, if it has any (test/boot-prefs/):
  # the push addon's, so its registering runs here too.
  adb shell rm -rf "$prefs"
  adb shell mkdir -p "$prefs"
  extra="test/boot-prefs/${name%.json}.xml"
  [ -f "$extra" ] && adb push "$extra" "$prefs/bare.unifiedpush.xml" > /dev/null
  adb shell chown -R "$uid:$uid" "$files" "$prefs"
  adb shell restorecon -R "$files" "$prefs" 2> /dev/null || true
  adb logcat -c
  adb logcat -b crash -c
  # Started as the launcher does, waiting until it's drawn, and saying so.
  # A new task each time (NEW_TASK | CLEAR_TASK): a stale one left from the
  # last run is otherwise brought to the front with no process behind it.
  adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
    "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" | grep -E 'Status|Error' || true
  sleep 5
  pid=$(adb shell pidof $app | tr -d '\r')
  sleep "$wait"
  # The background service restarts a process that died, so a new pid, or
  # anything in the crash buffer, is a death too.
  now=$(adb shell pidof $app | tr -d '\r')
  crashes=$(adb logcat -d -b crash | grep -c "$app" || true)
  # A restart moves the first run's errors to errors.previous.log.
  errors=$(adb shell cat "$files/errors.previous.log" "$files/errors.log" 2> /dev/null | tr -d '\r' || true)
  if [ -z "$pid" ] || [ "$now" != "$pid" ] || [ "$crashes" != 0 ]; then
    echo "FAIL $name: ekho died on start (pid '$pid' then '$now', $crashes crash lines)"
    adb logcat -d -b crash | tail -40
    adb logcat -d | grep -E 'FATAL|Abort message|DEBUG|AndroidRuntime|ActivityManager|ekho|bare' | tail -60 || true
    printf '%s\n' "$errors" | tail -30
    failed=1
  # The emulator's ARM translation has no file locks, so the linking store
  # can't open there ("function not implemented" from fd-lock); on a phone
  # it does. That one is the emulator's, not ekho's.
  elif printf '%s\n' "$errors" | grep 'uncaught:' | grep -qv 'uncaught: Error: function not implemented'; then
    echo "FAIL $name: an error got past the feature that threw it"
    printf '%s\n' "$errors" | tail -30
    failed=1
  elif [ -f "test/boot-prefs/${name%.json}.xml" ] && printf '%s\n' "$errors" | grep -q 'push: '; then
    # Push is set up in these: it must start, not just fail quietly.
    echo "FAIL $name: notifications when closed didn't start"
    printf '%s\n' "$errors" | grep 'push: ' | tail -10
    failed=1
  else
    echo "ok   $name"
    printf '%s\n' "$errors" | grep 'start: ' | sed 's/^/       /' || true
  fi
done
adb shell am force-stop $app
rm -rf "$states"
exit $failed
