#!/bin/sh
# Throwaway: start ekho many times, and say what the ones that died died of.
apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
adb root > /dev/null
for _ in $(seq 30); do
  [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
  sleep 1
done
adb install -r "$apk"
for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
  adb shell pm grant $app android.permission.$permission
done
python3 scripts/demo-state.py > /tmp/current.json
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
adb shell rm -f '/data/tombstones/*'
died=0
for n in $(seq 150); do
  adb shell am force-stop $app
  sleep 1
  adb shell "rm -rf $files; mkdir -p $files"
  adb push /tmp/current.json $files/state.json > /dev/null
  adb shell chown -R "$uid:$uid" $files
  adb shell restorecon -R $files 2> /dev/null
  adb logcat -b crash -c
  adb shell am start -W -f 0x10008000 -n $app/to.holepunch.bare.Activity > /dev/null
  sleep 3
  if adb logcat -d -b crash | grep -q "$app"; then
    died=$((died + 1))
    echo "DIED at start $n: $(adb logcat -d -b crash | grep -m1 'Fatal signal' | cut -c1-200)"
  fi
done
echo "RESULT: $died of 150 died"
for t in $(adb shell ls /data/tombstones | tr -d '\r' | grep -v pb | head -3); do
  echo "=== $t"
  adb shell cat "/data/tombstones/$t" | tr -d '\r' > /tmp/t
  head -60 /tmp/t
  grep -n -B12 -A6 -- '--->' /tmp/t
  grep -iE 'code_range|v8|anon:|libbare-kit|rwx|r-x' /tmp/t | head -60
done
exit 0
