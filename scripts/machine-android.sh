#!/bin/sh
# A machine (a server, a script) writing to a closed ekho: on a running
# emulator, with a push app that does the least one can (test/push-app) and a
# machine on the host (scripts/fake-machine.mjs, reached as 10.0.2.2):
#
#   added       the saved machine gets an address of its own, and is told it
#   open        ekho on screen: no notification, it's in the conversation
#   stopped     ekho's process ended: told by the machine's name and words
#   again       the same message delivered twice counts once
#   stranger    another key writing to that address: nothing told
#   damaged     what isn't a message: nothing told, nothing dies
#   more        two are one notification, with both lines
#   reopened    a tap on it opens its chat, takes them in, and leaves none waiting
#   link        an anypath:// link opens the screen that asks to add one,
#               ekho open and closed, and adds nothing by itself
#
#   sh scripts/machine-android.sh build/android/ekho.apk
# Needs adb, node, an emulator image that allows `adb root`, and the Android
# SDK's build tools (ANDROID_HOME) to build the push app.
set -e

apk=$1
app=casa.cassidy.ekho
pusher=casa.cassidy.ekho.testpush
files=/data/data/$app/files
port=7788
machine=http://127.0.0.1:$port
work=$(mktemp -d)

# The push app.
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-* | sort -V | tail -1)/android.jar
"$tools/aapt2" link -o "$work/push.apk" -I "$platform" --manifest test/push-app/AndroidManifest.xml
mkdir "$work/classes"
javac --release 17 -cp "$platform" -d "$work/classes" test/push-app/PushApp.java
"$tools/d8" --release --lib "$platform" --output "$work" $(find "$work/classes" -name '*.class')
(cd "$work" && zip -q push.apk classes.dex)
"$tools/zipalign" -f 4 "$work/push.apk" "$work/aligned.apk"
keytool -genkeypair -keystore "$work/key" -storepass testing -alias test -keyalg RSA -dname CN=test 2> /dev/null
"$tools/apksigner" sign --ks "$work/key" --ks-pass pass:testing "$work/aligned.apk"

# Out of node_modules, where Node doesn't take types off.
rm -rf build/anypath
mkdir -p build
cp -R node_modules/anypath build/anypath
node scripts/fake-machine.mjs build/anypath $port > "$work/machine.log" 2>&1 &
machine_pid=$!
trap 'kill $machine_pid 2> /dev/null || true; rm -rf "$work" build/anypath' EXIT
for _ in $(seq 20); do
  key=$(curl -s $machine/key || true)
  [ -n "$key" ] && break
  sleep 1
done
[ -n "$key" ] || { cat "$work/machine.log" && exit 1; }

adb root > /dev/null
for _ in $(seq 30); do
  [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
  sleep 1
done
adb install -r "$work/aligned.apk"
adb install -r "$apk"
for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
  adb shell pm grant $app android.permission.$permission
done
# As people have both: ekho asks, and push apps do too.
adb shell dumpsys deviceidle whitelist +$app > /dev/null
adb shell dumpsys deviceidle whitelist +$pusher > /dev/null

python3 scripts/demo-state.py | python3 -c "
import json, sys
s = json.load(sys.stdin)
s['setup'].update({'irc': False, 'lora': False, 'nostr': False, 'ntfy': [], 'places': []})
nas = dict(next(c for c in s['messenger']['contacts'] if not c['channel']))
key = '$key'
nas.update({'id': 'machine:' + key, 'name': 'nas', 'alias': None, 'nodes': [], 'nicks': [], 'nostr': [], 'ble': [], 'conversations': [], 'channel': False, 'places': [], 'placeNames': {}, 'saved': True, 'verified': 1766000000000, 'proofs': [{'path': 'machine', 'key': key, 'how': 'met', 'since': 1766000000000}], 'machine': {'key': key, 'inbox': 'http://10.0.2.2:$port/machine'}})
s['messenger']['contacts'].append(nas)
s['messenger']['threads'][nas['id']] = []
json.dump(s, sys.stdout)
" > "$work/state.json"
adb shell am force-stop $app
adb shell rm -rf "$files"
adb shell mkdir -p "$files"
adb push "$work/state.json" "$files/state.json" > /dev/null
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
adb shell chown -R "$uid:$uid" "$files"
adb shell restorecon -R "$files" 2> /dev/null || true
adb logcat -c

failed=0
ok() {
  echo "ok   $1"
}
fail() {
  echo "FAIL $1"
  adb logcat -d | grep -E 'ekho-push|testpush|AndroidRuntime|FATAL|ekho-listen' | tail -30 || true
  failed=1
}

launch() {
  adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
    "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null || true
}

# Ended as Android ends it for memory: not stopped, so it can be woken. Off
# screen first, as `am kill` leaves alone what's in front, and as root for one
# its service keeps up.
end() {
  adb shell input keyevent KEYCODE_HOME
  sleep 5
  pid=$(adb shell pidof $app | tr -d '\r')
  [ -n "$pid" ] && adb shell kill -9 "$pid"
  sleep 3
}

# deliver <token and body>: as a push app would.
deliver() {
  adb shell am broadcast --include-stopped-packages -n $pusher/.PushApp -a testpush.DELIVER \
    --es token "${1% *}" --es body "${1#* }" > /dev/null
  sleep 6
}

shown() {
  adb shell dumpsys notification --noredact | grep -c "$1" || true
}

on_screen() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  adb shell cat /sdcard/ui.xml | grep -c "$1" || true
}

waiting() {
  adb shell ls "$files/senders" 2> /dev/null | grep -c . || true
}

launch
for _ in $(seq 24); do
  sleep 5
  address=$(curl -s $machine/address)
  [ -n "$address" ] && break
done
if [ -n "$address" ]; then ok "added ($address)"; else fail "added: the machine was never told where to write" && exit 1; fi

deliver "$(curl -s -d 'one while open' $machine/send)"
if [ "$(shown 'one while open')" = 0 ]; then ok "open: not told"; else fail "open: told while on screen"; fi
if [ "$(waiting)" = 0 ]; then ok "open: taken in"; else fail "open: not taken in"; fi

end
message=$(curl -s -d 'disk is 91% full' $machine/send)
deliver "$message"
if [ "$(shown 'disk is 91% full')" -gt 0 ] && [ "$(shown 'android.title=String (nas)')" -gt 0 ]; then
  ok "stopped: told as nas"
else
  fail "stopped: not told"
fi

deliver "$message"
if [ "$(waiting)" = 1 ]; then ok "again: counted once"; else fail "again: $(waiting) kept"; fi

deliver "$(curl -s -d 'from a stranger' $machine/stranger)"
if [ "$(shown 'from a stranger')" = 0 ] && [ "$(waiting)" = 1 ]; then ok "stranger: not told"; else fail "stranger: told or kept"; fi

deliver "${message% *} AAAA"
deliver "${message% *} $(head -c 300 /dev/urandom | base64 -w 0 | tr '+/' '-_' | tr -d '=')"
if [ "$(waiting)" = 1 ] && [ "$(adb logcat -d -b crash | grep -c $app || true)" = 0 ]; then ok "damaged: dropped"; else fail "damaged"; fi

deliver "$(curl -s -d 'and now 95%' $machine/send)"
if [ "$(shown 'ekho.count=Integer (2)')" -gt 0 ]; then ok "more: one notification for both"; else fail "more: not joined"; fi

# Tapped: what its notification opens.
adb shell am start -W -n $app/bare.open.url.android.LinkActivity -a android.intent.action.VIEW \
  -d "anypath://chat/$key" > /dev/null
sleep 25
if [ "$(waiting)" = 0 ]; then ok "reopened: taken in"; else fail "reopened: $(waiting) still waiting"; fi
if [ "$(on_screen 'disk is 91% full')" -gt 0 ] && [ "$(on_screen 'and now 95%')" -gt 0 ]; then ok "reopened: its chat, with it"; else fail "reopened: its chat isn't open"; fi

# Another one's link. What's asked shows its name.
link="anypath://add?key=$(printf 'ab%.0s' $(seq 32))\&inbox=http%3A%2F%2F10.0.2.2%3A$port%2Fother\&name=backup"
adb shell am start -W -a android.intent.action.VIEW -d "$link" > /dev/null
sleep 6
if [ "$(on_screen 'backup')" -gt 0 ]; then ok "link: asked, ekho open"; else fail "link: not asked, ekho open"; fi
end
adb shell am start -W -a android.intent.action.VIEW -d "$link" > /dev/null
sleep 25
if [ "$(on_screen 'backup')" -gt 0 ]; then ok "link: asked, ekho closed"; else fail "link: not asked, ekho closed"; fi
if [ "$(adb shell cat "$files/state.json" | grep -c '"name":"backup"' || true)" = 0 ]; then ok "link: added nothing"; else fail "link: added by itself"; fi

errors=$(adb shell cat "$files/errors.previous.log" "$files/errors.log" 2> /dev/null | tr -d '\r' || true)
if printf '%s\n' "$errors" | grep -E 'machines|push: '; then fail "errors were written down"; fi
exit $failed
