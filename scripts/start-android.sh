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
  adb shell am start -W -n $main > /tmp/w; sleep 9
  adb logcat -d -v epoch > /tmp/log
  python3 - <<'Q'
import re
t0=None;m=[];first={}
for l in open('/tmp/log',errors='replace'):
  x=re.match(r'\s*(\d+\.\d+)',l)
  if not x: continue
  t=float(x[1])*1000
  if t0 is None and 'START u0' in l and 'casa.cassidy' in l: t0=t
  if not t0: continue
  for k,w in (('proc','Start proc'),('displayed','Displayed casa')):
    if w in l and 'casa.cassidy' in l and k not in first: first[k]=t; m.append((k,t-t0))
  y=re.search(r'BENCH (\S+) (\d+)',l)
  if y: m.append((y[1],float(y[2])-t0))
print('BENCH',' '.join('%s:%d'%(a,b) for a,b in sorted(m,key=lambda v:v[1])))
Q
}
use apk/ekho.apk
go; for i in 1 2 3 4 5; do go; done
pid=$(adb shell pidof $app)
grep -E " $pid " /tmp/log | cut -c1-170 | head -150
