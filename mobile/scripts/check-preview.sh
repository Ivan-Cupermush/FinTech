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
for i in {1..18}; do
  sleep 3
  if adb shell uiautomator dump /sdcard/offix.xml >/dev/null 2>&1 &&
    adb exec-out cat /sdcard/offix.xml >"$RUNNER_TEMP/screen.xml" &&
    grep -q "$marker" "$RUNNER_TEMP/screen.xml" &&
    adb shell pidof "$package" >/dev/null; then
    echo "$package rendered the sign-in screen."
    exit 0
  fi
done
adb logcat -d -s 'AndroidRuntime:E' 'ReactNativeJS:E' | tail -60
echo 'The native sign-in screen could not be verified' >&2
exit 1
