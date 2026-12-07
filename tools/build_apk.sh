#!/usr/bin/env bash
# 웹 앱 파일을 모두 넣은 안드로이드 APK 만들기(그레이들 없이 SDK 명령으로 직접).
# 쓰는 법: KS=서명열쇠.jks KS_PASS=암호 tools/build_apk.sh 결과.apk
#   SDK(기본 /opt/android)에 platforms;android-34, build-tools;34.0.0 이 있어야 한다.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=${1:?결과 APK 경로}
SDK=${ANDROID_SDK_ROOT:-/opt/android}
BT=$SDK/build-tools/34.0.0
JAR=$SDK/platforms/android-34/android.jar
: "${KS:?서명 열쇠(KS) 경로}" "${KS_PASS:?서명 열쇠 암호(KS_PASS)}"
W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT

# 1) 웹 앱 파일 → assets/www (안드로이드 원본·도구·설명 문서·저장소 파일은 뺌)
mkdir -p "$W/assets/www"
(cd "$ROOT" && git ls-files | grep -v -E '^(android/|tools/|\.git|README\.md$|사용설명\.md$)' | while IFS= read -r f; do
  mkdir -p "$W/assets/www/$(dirname "$f")"; cp "$f" "$W/assets/www/$f"; done)

# 2) 판 번호: 커밋 수(늘기만 함)와 커밋 앞 7자리
VC=$(cd "$ROOT" && git rev-list --count HEAD)
VN="1.0.$VC ($(cd "$ROOT" && git rev-parse --short=7 HEAD))"

# 3) 자원 묶기 + 자원 번호(R.java)
"$BT/aapt2" compile --dir "$ROOT/android/res" -o "$W/res.zip"
"$BT/aapt2" link -o "$W/base.apk" -I "$JAR" --manifest "$ROOT/android/AndroidManifest.xml" -R "$W/res.zip" \
  -A "$W/assets" --java "$W/gen" --min-sdk-version 29 --target-sdk-version 34 \
  --version-code "$VC" --version-name "$VN" -0 gz -0 wasm -0 ttf

# 4) 자바 → dex
mkdir -p "$W/cls" "$W/dex"
javac -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath "$JAR" -d "$W/cls" \
  $(find "$W/gen" "$ROOT/android/src" -name '*.java') 2>&1 | grep -v -E '^(Picked up|warning: \[options\]|[0-9]+ warnings?$)' || true
"$BT/d8" --release --min-api 29 --lib "$JAR" --output "$W/dex" $(find "$W/cls" -name '*.class')
(cd "$W/dex" && zip -q -j "$W/base.apk" classes.dex)

# 5) 정렬 + 서명
"$BT/zipalign" -p -f 4 "$W/base.apk" "$W/aligned.apk"
"$BT/apksigner" sign --ks "$KS" --ks-pass env:KS_PASS --out "$OUT" "$W/aligned.apk"
"$BT/apksigner" verify "$OUT"
echo "완성: $OUT  판 $VN  $(du -h "$OUT" | cut -f1)"
