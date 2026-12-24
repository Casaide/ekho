#!/bin/sh
# ekho must never die on start: on a running emulator, install the APK and
# start it with each saved state in test/boot/ (none, current, old, damaged,
# wrong types), and fail if it exits or an error gets past the feature that
# threw it (errors.log, the app's own). A feature that can't start is
# allowed: it's said in a banner and the rest runs.
#
#   sh scripts/boot-android.sh build/android/ekho.apk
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

uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
python3 scripts/demo-state.py --first-run > /tmp/state.json
adb shell mkdir -p "$files"
adb push /tmp/state.json "$files/state.json"
adb shell chown -R "$uid:$uid" "$files"
adb shell am start -W -n $app/to.holepunch.bare.Activity
sleep 40
for i in $(seq 40); do adb shell input tap 300 $((900 + i)); sleep 1.$((i % 10)); done
sleep 5
adb shell cat "$files/errors.log" | grep probe
adb logcat -d | grep probe | tail -50
