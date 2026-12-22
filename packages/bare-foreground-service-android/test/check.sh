#!/bin/sh
# The listener's message opening, checked on a desktop JVM (needs a JDK and
# node with this repo's dependencies installed):
#
#   sh packages/bare-foreground-service-android/test/check.sh
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
# org.json, which Android has built in.
curl -sSfL -o "$out/json.jar" https://repo1.maven.org/maven2/org/json/json/20240303/json-20240303.jar
node "$here/wraps.cjs" > "$out/wraps.json"
javac -d "$out/classes" -cp "$out/json.jar" \
  "$here/../android/Nip44.java" "$here/../android/Sealed.java" "$here/Check.java"
java -cp "$out/classes:$out/json.jar" bare.foreground.service.android.Check \
  "$here/nip44.vectors.json" "$out/wraps.json"
