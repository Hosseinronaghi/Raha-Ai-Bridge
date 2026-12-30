#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
: "${SDK:?Android SDK root}" "${SIGN_STORE:?PKCS12 path}" "${SIGN_PASS:?password}"
BT=${BT:-$SDK/build-tools/35.0.0}
JAR=${JAR:-$SDK/platforms/android-35/android.jar}
out=out
rm -rf "$out"
mkdir -p "$out"/{gen,classes}
"$BT/aapt2" compile --dir res -o "$out/res.zip"
"$BT/aapt2" link --custom-package ir.raha.aibridge -I "$JAR" --manifest AndroidManifest.xml -A assets --java "$out/gen" -o "$out/res.apk" "$out/res.zip"
if [[ -n "${ECJ:-}" ]];then
 java -jar "$ECJ" -proc:none -8 -nowarn -encoding UTF-8 -classpath "$JAR" -d "$out/classes" src/*.java $(find "$out/gen" -name '*.java')
else
 javac -encoding UTF-8 -source 8 -target 8 -cp "$JAR" -d "$out/classes" src/*.java $(find "$out/gen" -name '*.java')
fi
"$BT/d8" --min-api 28 --lib "$JAR" --output "$out" $(find "$out/classes" -name '*.class')
(cd "$out";zip -q res.apk classes.dex)
"$BT/zipalign" -f -p 4 "$out/res.apk" "$out/aligned.apk"
"$BT/apksigner" sign --ks "$SIGN_STORE" --ks-pass env:SIGN_PASS --out "$out/Raha.apk" "$out/aligned.apk"
"$BT/apksigner" verify --verbose --print-certs "$out/Raha.apk"
