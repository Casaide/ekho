#!/bin/sh
# Times how long ekho takes to open from closed, beside the version before, on a
# running emulator with demo data (scripts/demo-state.py): from the tap to its
# first page, as Android counts it. An emulator is slower than a phone, and no
# two runs agree, so only the two beside each other say anything.
#
#   sh scripts/start-android.sh build/ekho.apk [v0.98.0]
# Needs adb, gh, and an emulator image that allows `adb root`. Run it from
# Actions > APK > Run workflow, with start ticked.
set -e

apk=$1
before=${2:-$(gh release list --exclude-drafts --limit 1 --json tagName -q '.[0].tagName')}
out=$(mktemp -d)
gh release download "$before" -p '*.apk' -O "$out/before.apk"

adb root > /dev/null
for _ in $(seq 30); do
  [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
  sleep 1
done
python3 scripts/demo-state.py > "$out/state.json"

# prepare <apk> <app id>: installed, opened once and closed.
prepare() {
  files=/data/data/$2/files
  adb install -r "$1" > /dev/null
  for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
    adb shell pm grant "$2" android.permission.$permission
  done
  adb shell dumpsys deviceidle whitelist +"$2" > /dev/null
  uid=$(adb shell stat -c %u "/data/data/$2" | tr -d '\r')
  adb shell mkdir -p "$files"
  adb push "$out/state.json" "$files/state.json" > /dev/null
  adb shell chown -R "$uid:$uid" "$files"
  adb shell restorecon -R "$files" 2> /dev/null || true
  start "$2" > /dev/null
  sleep 20
}

# start <app id>: from closed, in milliseconds.
start() {
  adb shell am force-stop "$1"
  sleep 3
  main=$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$1" | tail -1 | tr -d '\r')
  adb shell am start -W -n "$main" | tr -d '\r' | sed -n 's/^TotalTime: //p'
}

aapt=$(ls "$ANDROID_HOME"/build-tools/*/aapt2 | tail -1)
now=$("$aapt" dump packagename "$apk")
was=casa.cassidy.ekho
if [ "$now" = "$was" ]; then
  # One after the other, as only one can be installed.
  prepare "$out/before.apk" $was
  for _ in $(seq 3); do echo "before $(start $was)"; sleep 4; done
  prepare "$apk" "$now"
  for _ in $(seq 3); do echo "now $(start "$now")"; sleep 4; done
else
  prepare "$out/before.apk" $was
  prepare "$apk" "$now"
  for _ in $(seq 3); do
    echo "before $(start $was)"
    adb shell am force-stop $was
    echo "now $(start "$now")"
    adb shell am force-stop "$now"
  done
fi
adb logcat -d | grep -i "Displayed casa.cassidy" || true

start "$now"
sleep 75
adb shell cat "/data/data/$now/files/errors.log" | grep BENCH || true
adb logcat -d -v epoch | grep -E "START u0.*cassidy|BENCH mark" | tail -12
