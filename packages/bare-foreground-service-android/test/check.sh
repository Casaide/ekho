#!/bin/sh
# The listener's message opening, checked on a desktop JVM (needs a JDK and
# node with this repo's dependencies installed):
#
#   sh packages/bare-foreground-service-android/test/check.sh
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
# org.json, which Android has built in: JSON_JAR if given, else from Maven.
if [ -n "$JSON_JAR" ]; then
  cp "$JSON_JAR" "$out/json.jar"
else
  curl -sSfL --retry 4 --retry-all-errors -o "$out/json.jar" \
    https://repo1.maven.org/maven2/org/json/json/20240303/json-20240303.jar
fi
echo "3cf6cd6892e32e2b4c1c39e0f52f5248a2f5b37646fdfbb79a66b46b618414ed  $out/json.jar" | sha256sum -c --quiet
node "$here/wraps.cjs" > "$out/wraps.json"
javac -d "$out/classes" -cp "$out/json.jar" \
  "$here/../android/Nip44.java" "$here/../android/Letters.java" "$here/../android/Sealed.java" "$here/../android/Opened.java" "$here/../android/Told.java" "$here/Check.java"
java -cp "$out/classes:$out/json.jar" bare.foreground.service.android.Check \
  "$here/nip44.vectors.json" "$out/wraps.json" "$here/bitchat.json"
