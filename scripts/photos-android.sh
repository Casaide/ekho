#!/bin/sh
# Photos in a chat, as phones take them (scripts/test-pictures.py), on a
# running emulator: each is there as a file already got, and ekho has to make
# its small copies and show them, and still be there after. One saved in
# Downloads, as a real one is; one that says it's far too large, and one that
# isn't a photo, stay files.
#
#   sh scripts/photos-android.sh build/android/ekho.apk
# Needs adb, an emulator image that allows `adb root`, and what
# test-pictures.py needs.
set -e

apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

for _ in $(seq 30); do
  [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
  adb root > /dev/null 2>&1 || true
  sleep 2
done

mkdir "$work/photos"
python3 scripts/test-pictures.py "$work/photos"
# Turned by its Exif, a photo held upright; a PNG of 30,000 by 30,000 by its
# header alone; and words with a photo's name.
python3 - "$work/photos" << 'PY'
import struct, sys, zlib
from PIL import Image
out = sys.argv[1]
exif = Image.Exif()
exif[0x0112] = 6
Image.open(out + '/big.jpg').resize((1200, 900)).save(out + '/turned.jpg', exif=exif)
chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
with open(out + '/bomb.png', 'wb') as f:
    f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 30000, 30000, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(b'\0' * 90001)) + chunk(b'IEND', b''))
open(out + '/words.jpg', 'w').write('not a photo')
PY

adb install -r "$apk"
for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
  adb shell pm grant $app android.permission.$permission
done
adb shell dumpsys deviceidle whitelist +$app > /dev/null
adb shell wm size 1080x2340
adb shell wm density 440
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')

# In Downloads, as ekho's own.
adb push "$work/photos/big.jpg" /sdcard/Download/saved.jpg > /dev/null
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
row=$(adb shell content query --uri content://media/external/downloads --projection _id:_display_name | tr -d '\r' |
  sed -n 's/.*_id=\([0-9]*\), _display_name=saved.jpg.*/\1/p' | head -1)
adb shell content update --uri "content://media/external/downloads/$row" --bind owner_package_name:s:$app
echo "in Downloads: $row"

python3 scripts/demo-state.py --files irc:jules > "$work/state.json"
python3 - "$work" "$files" "$row" << 'PY'
import json, os, sys, time
work, files, row = sys.argv[1:]
state = json.load(open(work + '/state.json'))
now = int(time.time() * 1000)
thread, records, names = [], [], sorted(os.listdir(work + '/photos')) + ['saved.jpg']
for n, name in enumerate(names):
    id = '%032x' % (n + 1)
    thread.append({'id': n + 1, 'contact': 'irc:jules', 'from': None, 'text': name, 'via': 'nostr', 'state': 'received',
                   'reason': None, 'address': None, 'time': now - 60000 + n, 'file': {'id': id, 'name': name, 'size': 1000}})
    saved = 'content://media/external/downloads/' + row if name == 'saved.jpg' else files + '/test/' + name
    records.append({'id': id, 'contact': 'irc:jules', 'way': 'in', 'name': name, 'size': 1000, 'have': 1000,
                    'key': id * 2, 'encryption': id * 2, 'folder': None, 'state': 'done', 'at': now, 'moved': now,
                    'told': True, 'said': now, 'saving': None, 'saved': saved, 'problem': None})
    print(id, name)
state['messenger']['threads']['irc:jules'] = thread
json.dump(state, open(work + '/state.json', 'w'))
json.dump(records, open(work + '/files.json', 'w'))
PY

adb shell am force-stop $app
adb shell rm -rf "$files"
adb shell mkdir -p "$files/files" "$files/test"
adb push "$work/photos/." "$files/test/" > /dev/null
adb push "$work/state.json" "$files/state.json" > /dev/null
adb push "$work/files.json" "$files/files/files.json" > /dev/null
adb shell chown -R "$uid:$uid" "$files"
adb shell restorecon -R "$files" 2> /dev/null || true
adb logcat -c
adb logcat -b crash -c
adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
  "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
sleep 15
pid=$(adb shell pidof $app | tr -d '\r')

copies() {
  adb shell ls "$files/photos" 2> /dev/null | tr -d '\r'
}
# Until every one was tried: the big PNG alone takes a while here.
before=
for _ in $(seq 20); do
  sleep 15
  now=$(copies)
  [ -n "$now" ] && [ "$now" = "$before" ] && ! echo "$now" | grep -q part && break
  before=$now
done
copies

failed=0
n=0
for name in $(ls "$work/photos") saved.jpg; do
  n=$((n + 1))
  id=$(printf '%032x' $n)
  got=$(copies | sed -n "s/^in-$id-\(.*\)\.jpg$/\1/p")
  case $name in
    bomb.png | words.jpg) want='' ;;
    # Held upright, so taller than wide.
    *) want=480x640 ;;
  esac
  # Ten bits a colour: the emulator has nothing that reads those.
  if [ "$got" = "$want" ] || { [ "$name" = deep.heic ] && [ -z "$got" ]; }; then
    echo "ok   $name (${got:-stays a file})"
  else
    echo "FAIL $name: '$got', wanted '$want'"
    failed=1
  fi
done

if [ -n "$pid" ] && [ "$(adb shell pidof $app | tr -d '\r')" = "$pid" ] &&
  [ "$(adb logcat -d -b crash | grep -c "$app" || true)" = 0 ]; then
  echo 'ok   ekho is still there'
else
  echo 'FAIL ekho ended'
  failed=1
fi
adb exec-out screencap -p > "$work/chat.png"
echo '-----BEGIN chat'
base64 -w 200 "$work/chat.png"
echo '-----END chat'
if [ $failed = 1 ]; then
  adb logcat -d | grep -E 'ekho-pick|ImageDecoder|FATAL|Abort message' | cut -c1-300 | tail -60 || true
  adb shell cat "$files/errors.log" | tail -20 || true
fi
exit $failed
