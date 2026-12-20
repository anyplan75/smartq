#!/usr/bin/env bash
# SmartQ 맥 앱 → App Store Connect / TestFlight
# 비밀 열쇠 값은 화면에 찍지 않습니다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

TEAM_ID="${APPLE_TEAM_ID:-ZJYZ656BL8}"
BUNDLE_ID="com.anyplan75.smartq.mac"
BUILD_DIR="$ROOT/build/mac"
ARCHIVE_PATH="$BUILD_DIR/SmartQMac.xcarchive"
EXPORT_DIR="$BUILD_DIR/export"
PROJ="$ROOT/apple/SmartQ.xcodeproj"

KEY_DIR="${HOME}/.appstoreconnect/private_keys"
META_FILE="$(find "$KEY_DIR" -maxdepth 1 -name '*.txt' -print -quit)"
if [[ -z "$META_FILE" ]]; then
  echo "App Store Connect 열쇠 폴더에 이름 파일이 없습니다." >&2
  exit 1
fi

eval "$(python3 - "$META_FILE" <<'PY'
import shlex, sys
from pathlib import Path
vals = {}
for line in Path(sys.argv[1]).read_text().splitlines():
    if "=" not in line or line.strip().startswith("#"):
        continue
    key, value = line.split("=", 1)
    vals[key.strip()] = value.strip().strip('"').strip("'")
need = ("ASC_KEY_ID", "ASC_ISSUER_ID")
missing = [name for name in need if not vals.get(name)]
if missing:
    sys.stderr.write("열쇠 이름 파일에 필요한 항목이 없습니다.\n")
    sys.exit(1)
print(f"ASC_KEY_ID={shlex.quote(vals['ASC_KEY_ID'])}")
print(f"ASC_ISSUER_ID={shlex.quote(vals['ASC_ISSUER_ID'])}")
PY
)"

KEY_PATH="$KEY_DIR/AuthKey_${ASC_KEY_ID}.p8"
if [[ ! -f "$KEY_PATH" ]]; then
  echo "App Store Connect 비공개 열쇠 파일이 없습니다." >&2
  exit 1
fi

redact_log() {
  python3 -c 'import sys,re
text=sys.stdin.read()
text=re.sub(r"AuthKey_[A-Za-z0-9]+\.p8","AuthKey_[redacted].p8",text)
text=re.sub(r"identifier:\s*[A-Za-z0-9]+","identifier: [redacted]",text)
text=re.sub(r"issuer:\s*[0-9a-fA-F-]{8,}","issuer: [redacted]",text)
text=re.sub(r"(authenticationKeyID\s+)\S+",r"\1[redacted]",text)
text=re.sub(r"(authenticationKeyIssuerID\s+)\S+",r"\1[redacted]",text)
text=re.sub(r"(apiKey\s+)\S+",r"\1[redacted]",text)
text=re.sub(r"(apiIssuer\s+)\S+",r"\1[redacted]",text)
text=re.sub(r"(ASC_KEY_ID=)\S+",r"\1[redacted]",text)
text=re.sub(r"(ASC_ISSUER_ID=)\S+",r"\1[redacted]",text)
sys.stdout.write(text)'
}

SIGNING_UNLOCK="${HOME}/.appstoreconnect/signing/unlock.sh"
if [[ -x "$SIGNING_UNLOCK" ]]; then
  # shellcheck disable=SC1090
  source "$SIGNING_UNLOCK" || true
fi

mkdir -p "$BUILD_DIR"
cat > "$BUILD_DIR/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key>
	<string>app-store-connect</string>
	<key>destination</key>
	<string>export</string>
	<key>signingStyle</key>
	<string>automatic</string>
	<key>teamID</key>
	<string>${TEAM_ID}</string>
	<key>uploadSymbols</key>
	<true/>
	<key>manageAppVersionAndBuildNumber</key>
	<false/>
</dict>
</plist>
PLIST

echo "== HubBundle 동기화 (내장 허브+UI) =="
bash "$ROOT/scripts/sync-hub-bundle-for-mac.sh"

echo "== xcodegen =="
(
  cd "$ROOT/apple"
  xcodegen generate
)

echo "== 맥 Archive =="
rm -rf "$ARCHIVE_PATH"
xcodebuild archive \
  -project "$PROJ" \
  -scheme SmartQMac \
  -configuration Release \
  -destination 'generic/platform=macOS' \
  -archivePath "$ARCHIVE_PATH" \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  -allowProvisioningUpdates \
  -authenticationKeyPath "$KEY_PATH" \
  -authenticationKeyID "$ASC_KEY_ID" \
  -authenticationKeyIssuerID "$ASC_ISSUER_ID" \
  2>&1 | redact_log

echo "== Distribution Export =="
rm -rf "$EXPORT_DIR"
mkdir -p "$EXPORT_DIR"
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportOptionsPlist "$BUILD_DIR/ExportOptions.plist" \
  -exportPath "$EXPORT_DIR" \
  -allowProvisioningUpdates \
  -authenticationKeyPath "$KEY_PATH" \
  -authenticationKeyID "$ASC_KEY_ID" \
  -authenticationKeyIssuerID "$ASC_ISSUER_ID" \
  2>&1 | redact_log

PKG="$(find "$EXPORT_DIR" -maxdepth 2 \( -name '*.pkg' -o -name '*.ipa' \) -print -quit)"
APP="$(find "$EXPORT_DIR" -maxdepth 2 -name '*.app' -print -quit)"
UPLOAD_FILE="${PKG:-}"
if [[ -z "$UPLOAD_FILE" && -n "$APP" ]]; then
  UPLOAD_FILE="$APP"
fi
if [[ -z "$UPLOAD_FILE" ]]; then
  echo "맥 배포 패키지가 없습니다." >&2
  ls -laR "$EXPORT_DIR" >&2 || true
  exit 1
fi

echo "== TestFlight 업로드 (맥) =="
xcrun altool --upload-app \
  --type macos \
  --file "$UPLOAD_FILE" \
  --apiKey "$ASC_KEY_ID" \
  --apiIssuer "$ASC_ISSUER_ID" \
  2>&1 | redact_log

echo "맥 업로드 요청 완료. 번들: ${BUNDLE_ID}"
