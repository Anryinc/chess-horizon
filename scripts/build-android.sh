#!/bin/sh
# Build the site with a relative base and pack it into a release APK and AAB.
# Signing: android/keystore.properties or ANDROID_KEYSTORE_* env vars.
# Without a keystore the release artifacts are signed with the debug key so they still install.
set -eu
cd "$(dirname "$0")/.."

export JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/java-21-openjdk-amd64}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/android-sdk}"
export VITE_BASE=./

npm run build

assets="android/app/src/main/assets"
mkdir -p "$assets"
find "$assets" -mindepth 1 ! -name '.gitkeep' -delete
cp -a dist/. "$assets/"
rm -f "$assets"/*.map

printf 'sdk.dir=%s\n' "$ANDROID_HOME" > android/local.properties

cd android
chmod +x ./gradlew
./gradlew assembleRelease bundleRelease --no-daemon
echo "APK: android/app/build/outputs/apk/release/"
echo "AAB: android/app/build/outputs/bundle/release/"
