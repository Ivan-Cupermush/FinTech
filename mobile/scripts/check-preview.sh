#!/usr/bin/env bash
# Ubuntu GitHub-hosted runner. Verify that Hermes and the native views start without Metro.
set -euo pipefail
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
# The SDK tools and emulator can otherwise resolve different default AVD homes.
export ANDROID_USER_HOME="$RUNNER_TEMP/offix-android"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
test -e /dev/kvm
sudo chown "$(id -u)" /dev/kvm
image='system-images;android-35;default;x86_64'
sdkmanager --install 'emulator' 'platform-tools' "$image" >/dev/null
avd="$ANDROID_AVD_HOME/offix35.avd"
avdmanager create avd --force --name offix35 --path "$avd" --package "$image" --device pixel_4 <<< no
test -s "$avd/config.ini"
# Explicit index for command-line tools that still write the ini to the legacy home.
printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$avd" > "$ANDROID_AVD_HOME/offix35.ini"
emulator -list-avds | grep -Fx offix35
adb start-server
emulator -avd offix35 -no-window -no-snapshot -no-boot-anim -no-audio \
  -gpu swiftshader -cores 2 -memory 2048 >"$RUNNER_TEMP/emulator.log" 2>&1 &
emu=$!
trap 'kill "$emu" 2>/dev/null || true' EXIT
for i in {1..100}; do
  if ! kill -0 "$emu" 2>/dev/null; then tail -50 "$RUNNER_TEMP/emulator.log"; exit 1; fi
  if [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; then break; fi
  sleep 2
done
if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" != 1 ]]; then
  tail -50 "$RUNNER_TEMP/emulator.log"
  exit 1
fi
adb shell input keyevent 82
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
package=ru.offix.preview
activity=.MainActivity
marker='offixcrm\.ru'
apk=dist/offix-preview.apk
if [[ "${1:-}" == linen ]]; then
  package=ru.offix.linen
  activity=com.mesnation.MainActivity
  marker='Войти'
  apk=dist/offix-linen.apk
fi
adb install "$apk"
adb logcat -c
adb shell am start -W -n "$package/$activity"
screen="$RUNNER_TEMP/screen.xml"
tap_control() {
  local point
  point=$(python3 - "$screen" "$1" "$2" <<'PY'
import re, sys, xml.etree.ElementTree as ET
for node in ET.parse(sys.argv[1]).iter('node'):
    if node.get('package') != sys.argv[2]:
        continue
    if sys.argv[3] not in (node.get('resource-id'), node.get('text'), node.get('content-desc')):
        continue
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', node.get('bounds', '')))
    print((x1+x2)//2, (y1+y2)//2)
    break
PY
)
  [[ "$point" =~ ^([0-9]+)[[:space:]]([0-9]+)$ ]] || return 1
  adb shell input tap "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
}

offline_tapped=0
for i in {1..18}; do
  sleep 3
  adb shell uiautomator dump /sdcard/offix.xml >/dev/null 2>&1 || continue
  adb exec-out cat /sdcard/offix.xml >"$screen" || continue
  # Cold boot can leave the Android launcher (Quickstep) dialog above the app.
  # Only wait for that exact system process. Never dismiss a failure in our app.
  if grep -q 'android:id/aerr_wait' "$screen" &&
     adb shell dumpsys window | grep 'mCurrentFocus=.*Application Not Responding: com.android.launcher3}' >/dev/null; then
    if tap_control android android:id/aerr_wait; then
      echo 'Waiting for Android launcher after cold boot.'
      continue
    fi
  fi
  # The company endpoint may be reachable only from the customer's network.
  # Exercise the actual offline button, then require the real sign-in screen.
  if [[ "$package" == ru.offix.linen && "$offline_tapped" == 0 ]] && grep -q 'Всё равно войти' "$screen"; then
    if tap_control "$package" 'Всё равно войти'; then
      echo 'Company endpoint unavailable. Opening the login form offline.'
      offline_tapped=1
    fi
    continue
  fi
  if grep -q "$marker" "$screen" && adb shell pidof "$package" >/dev/null; then
    # GL mounting can trail the first frame. Require the same process to survive it.
    pid=$(adb shell pidof "$package" | tr -d '\r')
    sleep 5
    if [[ -z "$pid" || "$(adb shell pidof "$package" | tr -d '\r')" != "$pid" ]]; then break; fi
    echo "$package rendered the sign-in screen."
    exit 0
  fi
done
# Native crashes such as a missing JNI binding do not reach ReactNativeJS.
adb shell dumpsys window | grep mCurrentFocus || true
adb logcat -d -b crash | grep -E 'Fatal signal|Abort message|libexpo-gl.so' | tail -12 || true
adb logcat -d -s 'AndroidRuntime:E' 'ReactNativeJS:E' | tail -60
echo 'The native sign-in screen could not be verified' >&2
exit 1
