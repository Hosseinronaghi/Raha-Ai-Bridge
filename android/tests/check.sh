#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
: "${JSON_JAR:?set JSON_JAR to org.json jar}"
JAR=${JAR:-$SDK/platforms/android-35/android.jar}
if [[ -n "${ECJ:-}" ]];then
  compiler=(java -jar "$ECJ" -proc:none -8 -nowarn)
else
  compiler=(javac -source 8 -target 8)
fi
cp="out/classes:$JSON_JAR:$JAR"
"${compiler[@]}" -encoding UTF-8 -cp "$cp" -d out/checks tests/Verify.java
java -cp "out/checks:$cp" ir.raha.aibridge.Verify
"${compiler[@]}" -encoding UTF-8 -cp "$JSON_JAR" -d out/flow src/Net.java src/Plan.java tests/Flow.java
java -cp "out/flow:$JSON_JAR" ir.raha.aibridge.Flow
