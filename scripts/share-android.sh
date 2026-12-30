#!/bin/sh
# Sharing into ekho from another app (test/share-app), on a running emulator:
#
#   listed      ekho is in the share menu, for words, a photo and several files
#   open        words shared with ekho open wait in the message box, unsent
#   closed      the same with ekho's process ended
#   photo       a photo's name shows, a chat that can't take it says why, and
#               Send offers it to one that can
#   photos      several, one of which can't be opened: the rest come
#   slow        one that takes seconds to open still comes
#   offered     the chats last written in are in the share menu by name, and
#               one picked there opens with the words in its message box; the
#               menu itself shows one, and writing in one is told to Android
#   own         a path to ekho's own keys is never opened
#   huge, odd   far too many words, and extras nothing can read: cut or left
#               out, and ekho starts
#
#   sh scripts/share-android.sh build/ekho.apk
# Needs adb, an emulator image that allows `adb root`, and the Android SDK's
# build tools (ANDROID_HOME) to build the other app.
set -e

apk=$1
app=casa.cassidy.ekho
sharer=casa.cassidy.ekho.testshare
files=/data/data/$app/files
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-* | sort -V | tail -1)/android.jar
"$tools/aapt2" link -o "$work/share.apk" -I "$platform" --manifest test/share-app/AndroidManifest.xml
mkdir "$work/classes"
javac --release 17 -cp "$platform" -d "$work/classes" test/share-app/*.java
"$tools/d8" --release --lib "$platform" --output "$work" $(find "$work/classes" -name '*.class')
(cd "$work" && zip -q share.apk classes.dex)
"$tools/zipalign" -f 4 "$work/share.apk" "$work/aligned.apk"
keytool -genkeypair -keystore "$work/key" -storepass testing -alias test -keyalg RSA -dname CN=test 2> /dev/null
"$tools/apksigner" sign --ks "$work/key" --ks-pass pass:testing "$work/aligned.apk"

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
adb shell dumpsys deviceidle whitelist +$app > /dev/null
adb shell wm size 1080x2340
adb shell wm density 440

python3 scripts/demo-state.py --files > "$work/state.json"
adb shell am force-stop $app
adb shell rm -rf "$files"
adb shell mkdir -p "$files"
adb push "$work/state.json" "$files/state.json" > /dev/null
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
adb shell chown -R "$uid:$uid" "$files"
adb shell restorecon -R "$files" 2> /dev/null || true
adb logcat -c
adb logcat -b crash -c

failed=0
ok() {
  echo "ok   $1"
}
fail() {
  echo "FAIL $1"
  adb shell cat /sdcard/ui.xml | grep -o 'text="[^"]\+"' | head -40 || true
  adb logcat -d | grep -E 'FATAL|BINDER TRANSACTION|TransactionTooLarge|START u0|testshare' | tail -20 || true
  failed=1
}
check() {
  if [ "$2" -gt 0 ]; then ok "$1"; else fail "$1"; fi
}

end() {
  adb shell input keyevent KEYCODE_HOME
  sleep 4
  pid=$(adb shell pidof $app | tr -d '\r')
  [ -n "$pid" ] && adb shell kill -9 "$pid"
  sleep 3
}

# share <what> <seconds> [chat]: from the other app, and time for ekho to come up.
share() {
  adb shell am start -W -n $sharer/.ShareApp --es what "$1" ${3:+--es to "$3"} > /dev/null
  sleep "$2"
}

on_screen() {
  adb shell rm -f /sdcard/ui.xml
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  adb shell cat /sdcard/ui.xml | grep -ci -- "$1" || true
}

# press <words> [right]: what says that, or what's right of it, as send has none.
press() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  at=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    if text.startswith(sys.argv[1]):
        a, b, c, d = map(int, re.findall(r"\d+", box))
        print(c + 60 if len(sys.argv) > 2 else (a + c) // 2, (b + d) // 2)
        break
' "$@")
  if [ -z "$at" ]; then
    echo "nothing says $1" && return
  fi
  adb shell input tap $at
  sleep 4
}

shot() {
  adb exec-out screencap -p > "$work/$1.png"
  echo "-----BEGIN $1"
  base64 -w 200 "$work/$1.png"
  echo "-----END $1"
}

for kind in 'SEND -t text/plain' 'SEND -t image/jpeg' 'SEND_MULTIPLE -t application/pdf'; do
  check "listed: $kind" "$(adb shell cmd package query-activities --brief -a android.intent.action.$kind | grep -c "$app/" || true)"
done

adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
  "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
sleep 25
share words 6
check 'open: asked who for' "$(on_screen 'Trail map https://example.com/trail')"
shot share-words
press '#hiking'
check 'open: in the message box' "$(on_screen 'Trail map https://example.com/trail')"
shot share-words-chat
sleep 3
if [ "$(adb shell cat "$files/state.json" | grep -c 'example.com/trail' || true)" = 0 ]; then ok 'open: nothing sent'; else fail 'open: sent by itself'; fi

shortcuts() {
  adb shell dumpsys shortcut $app | tr -d '\r'
}
check 'offered: by name' "$(shortcuts | grep -c 'bare.files.android.WORDS' || true)"
check 'offered: as a share target' "$(adb shell cmd shortcut get-shortcuts --flags 2 $app | grep -c 'Lena' || true)"
shortcuts | grep -E 'ShortcutInfo|categories|shortLabel|targetClass' | cut -c 1-200 | head -30
adb shell am start -W -n $sharer/.ShareApp --es what words --ez menu true > /dev/null
sleep 6
check 'offered: in the menu itself' "$(on_screen 'Lena')"
shot share-menu
adb shell input keyevent KEYCODE_BACK
sleep 2
share words 6 '!a7c3e91f'
check 'offered: her chat, not asked' "$(on_screen 'Trail map https://example.com/trail')"
if [ "$(on_screen 'share with')" = 0 ]; then ok 'offered: not asked'; else fail 'offered: asked'; fi
shot share-offered
end
share words 25 '!a7c3e91f'
check 'offered, closed: in the message box' "$(on_screen 'Trail map https://example.com/trail')"
if [ "$(on_screen 'share with')" = 0 ]; then ok 'offered, closed: not asked'; else fail 'offered, closed: asked'; fi

end
share words 25
check 'closed: asked who for' "$(on_screen 'Trail map https://example.com/trail')"

end
share photo 25
check 'photo: its name' "$(on_screen 'trip.jpg')"
check 'photo: why not there' "$(on_screen 'private chats only')"
shot share-photo
uses() {
  adb shell dumpsys usagestats | grep 'SHORTCUT_INVOCATION' | grep -c 'irc:jules' || true
}
before=$(uses)
press jules
check 'photo: by the message box' "$(on_screen 'straight to jules')"
shot share-photo-chat
press Message right
sleep 6
check 'photo: offered' "$(adb shell cat "$files/files/files.json" | grep -c 'trip.jpg' || true)"
check 'offered: told it was written in' "$(($(uses) - before))"
adb shell dumpsys usagestats | grep 'SHORTCUT_INVOCATION' | tail -5
adb shell cat "$files/files/files.json" | grep -o '"name":"trip.jpg".\{0,60\}\|"state":"[a-z]*"' || true

share photos 8
check 'photos: two came' "$(on_screen '2 files')"
check 'photos: one did not' "$(on_screen "1 file left out")"
share slow 1
shot share-slow
sleep 10
check 'slow: it came' "$(on_screen 'slow.jpg')"

adb shell input keyevent KEYCODE_BACK
sleep 3
share own 8
check 'own: refused' "$(on_screen "open what was shared")"
if [ "$(on_screen 'state.json')" = 0 ]; then ok 'own: not taken'; else fail 'own: taken'; fi

end
share huge 25
check 'huge: cut' "$(on_screen 'only the start')"
end
share odd 25
if [ -n "$(adb shell pidof $app | tr -d '\r')" ]; then ok 'odd: ekho is up'; else fail 'odd: ekho died'; fi

if [ "$(adb logcat -d -b crash | grep -c "$app" || true)" = 0 ]; then ok 'nothing crashed'; else
  adb logcat -d -b crash | tail -40
  fail 'something crashed'
fi
errors=$(adb shell cat "$files/errors.previous.log" "$files/errors.log" 2> /dev/null | tr -d '\r' || true)
printf '%s\n' "$errors" | tail -20
if printf '%s\n' "$errors" | grep -E 'sharing from other apps'; then fail 'errors were written down'; fi
exit $failed
