#!/usr/bin/env bash
# Builds NeedleDrop TV debug APK with SDK build-tools directly (no Gradle/Maven needed).
set -euo pipefail
SDK="${ANDROID_HOME:-$HOME/sdk}"; BT="$SDK/build-tools/35.0.0"; JAR="$SDK/platforms/android-34/android.jar"
cd "$(dirname "$0")"; M=app/src/main; O=build; rm -rf $O NeedleDrop-TV-debug.apk; mkdir -p $O/{res,gen,classes,dex}
"$BT/aapt2" compile --dir $M/res -o $O/res/res.zip
"$BT/aapt2" link -I "$JAR" --manifest $M/AndroidManifest.xml -o $O/unsigned.apk $O/res/res.zip --java $O/gen --debug-mode
javac -Xlint:-options --release 8 -cp "$JAR" -d $O/classes $(find $M/java $O/gen -name "*.java")
(cd $O/classes && jar cf ../classes.jar .); "$BT/d8" --min-api 23 --lib "$JAR" --output $O/dex $O/classes.jar
cp $O/unsigned.apk $O/withdex.apk; (cd $O/dex && zip -q ../withdex.apk classes.dex)
"$BT/zipalign" -f -p 4 $O/withdex.apk $O/aligned.apk
KS=debug.keystore
[ -f $KS ] || keytool -genkeypair -keystore $KS -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
"$BT/apksigner" sign --ks $KS --ks-pass pass:android --key-pass pass:android --out NeedleDrop-TV-debug.apk $O/aligned.apk
"$BT/apksigner" verify --print-certs NeedleDrop-TV-debug.apk | head -1
echo "BUILD OK: $(pwd)/NeedleDrop-TV-debug.apk"
