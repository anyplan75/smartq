#!/usr/bin/env bash
# SmartQ 맥 허브 설치 패키지(DMG/ZIP) 빌드
# - 클라우드/리눅스에서는 코드·의존성만 준비 가능
# - 서명·공증·배포는 맥미니에서 이 스크립트 + CSC_* / 키체인으로 실행
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# shellcheck source=scripts/lib/signing-keychain.sh
source "$ROOT/scripts/lib/signing-keychain.sh"

echo "==> 1) 의존성"
if [[ ! -d node_modules ]]; then
  npm ci || npm install
fi

echo "==> 2) 허브 UI · 서버 · Electron 빌드"
npm run build:hub
npm run build:server
npm run build:electron

echo "==> 3) electron-builder (mac dmg+zip)"
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "경고: 현재 OS=$(uname -s) — DMG는 macOS에서만 생성됩니다."
  echo "코드 빌드(dist-hub/dist-server/dist-electron)는 완료. 맥미니에서 이 스크립트를 다시 실행하세요."
  exit 0
fi

if signing_keychain_has_pass; then
  signing_keychain_open
fi
npx electron-builder --mac dmg zip --publish never

echo "==> 완료: release/ 폴더의 SmartQ Hub *.dmg / *.zip"
ls -la release/ || true
