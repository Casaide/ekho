#!/bin/sh
# bench: apk/before.apk and apk/after.apk, at night
app=casa.cassidy.ekho; files=/data/data/$app/files
adb root > /dev/null; sleep 5; adb wait-for-device
adb logcat -G 16M
python3 scripts/demo-state.py > /tmp/state.json
main=$app/to.holepunch.bare.Activity
adb shell cmd uimode night yes
use() {
  adb install -r "$1" || echo "install failed: $1"
  for p in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do adb shell pm grant $app android.permission.$p; done
  adb shell dumpsys deviceidle whitelist +$app > /dev/null
  uid=$(adb shell stat -c %u /data/data/$app | tr -d '\r')
  adb shell mkdir -p $files; adb push /tmp/state.json $files/state.json > /dev/null
  adb shell chown -R $uid:$uid $files; adb shell restorecon -R $files || true
}
go() {
  adb shell am force-stop $app; sleep 2; adb logcat -c
  adb shell am start -W -n $main > /tmp/w; sleep 5
  adb logcat -d > /tmp/log
  echo "BENCH $1 $(grep TotalTime /tmp/w) $(grep -o 'Displayed casa.*' /tmp/log | tail -1) $(wc -l < /tmp/log) $(adb shell pidof $app)"
}
for round in 1 2 3; do
  for apk in before after; do
    use apk/$apk.apk
    go warm-$apk; sleep 5
    for i in 1 2 3 4; do go $apk; done
    [ $round = 1 ] && { grep -iE "bare|ekho|FATAL|AndroidRuntime" /tmp/log | head -40; adb exec-out screencap -p | base64 -w0 | sed "s/^/PNG-$apk /"; echo; }
  done
done
adb shell cat $files/errors.log | tail -30
