#!/bin/sh
# Every screenshot from the real app with demo data (scripts/demo-state.py),
# rendered under Xvfb at twice the pixel density: the README's in
# docs/screenshots/, the Play listing's in store/play/ (no taller than twice
# their width, as Play asks). Needs Linux with libwebkitgtk-6.0-4, xvfb,
# xdotool and imagemagick, after npm install.
set -e

npx bare-build app.ts \
  --host linux-x64 \
  --runtime bare-native/runtime \
  --defer bare-navigation-android \
  --defer bare-notifications-android \
  --defer bare-foreground-service-android \
  --defer bare-open-url-android \
  --defer bare-notifications-darwin \
  --defer bare-open-url-darwin \
  --name ekho \
  --identifier casa.cassidy.ekho \
  --out build/linux

app=$PWD/build/linux/ekho.AppDir/usr/bin/ekho
home=$(mktemp -d)
mkdir -p "$home/.ekho" store/play
scale=2

# shot <file> <width>x<height> <taps> <demo-state args> [app args]: taps
# are "x,y ..." in the app's own points, made in order once it's up.
shot() {
  file=$1 size=$2 taps=$3 state=$4
  shift 4
  w=${size%x*} h=${size#*x}
  python3 scripts/demo-state.py $state > "$home/.ekho/state.json"
  Xvfb :99 -screen 0 $((w * scale + 200))x$((h * scale + 200))x24 > /dev/null 2>&1 &
  xvfb=$!
  sleep 1
  DISPLAY=:99 GDK_SCALE=$scale HOME=$home "$app" -- --size=$size "$@" > /dev/null 2>&1 &
  pid=$!
  sleep 10
  for c in $taps; do
    DISPLAY=:99 xdotool mousemove $((${c%,*} * scale)) $((${c#*,} * scale)) click 1
    sleep 2
  done
  DISPLAY=:99 xdotool mousemove $((w * scale + 150)) $((h * scale + 150))
  sleep 1
  DISPLAY=:99 import -window root -crop $((w * scale))x$((h * scale))+0+0 +repage "$file"
  kill $pid $xvfb
  wait $pid $xvfb 2> /dev/null || true
  echo "$file"
}

translations=--translations=$PWD/scripts/demo-translations.json

shot docs/screenshots/phone-chats.png 390x844 '' ''
shot docs/screenshots/phone-settings.png 390x844 332,32 ''
shot docs/screenshots/phone-thread.png 390x844 '' '!a7c3e91f'
shot docs/screenshots/phone-translate.png 390x844 '' '#hiking' "$translations"
shot docs/screenshots/desktop.png 1240x780 '' '!a7c3e91f'

shot store/play/1-chats.png 405x810 '' ''
shot store/play/2-thread.png 405x810 '' '!a7c3e91f'
shot store/play/3-settings.png 405x810 347,32 ''
shot store/play/4-translate.png 405x810 '' '#hiking' "$translations"

rm -rf "$home"
