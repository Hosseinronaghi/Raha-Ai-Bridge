#!/usr/bin/env bash
set -euo pipefail
app=ir.raha.aibridge.mobile
apk=distribution/Raha-AI-Bridge-1.2.0-Android.apk
trap 'adb logcat -d -b crash | tail -65' ERR
adb shell input keyevent 82
launch(){
  adb shell am start -W -n "$app/ir.raha.aibridge.Main"
  sleep 3
  adb shell pidof "$app"
  adb shell uiautomator dump /sdcard/raha.xml
  adb exec-out cat /sdcard/raha.xml > /tmp/raha.xml
  grep -Fq 'Grok Build' /tmp/raha.xml
  grep -Fq 'رها' /tmp/raha.xml
}
adb install "$apk"
launch
adb shell svc wifi disable
adb shell svc data disable
adb shell am force-stop "$app"
launch
adb shell svc data enable
adb shell svc wifi enable
adb install -r "$apk"
launch
adb shell dumpsys package "$app" | grep 'versionName=1.2.0'
echo 'PASS signed package install, RTL controls, offline restart, reinstall'
