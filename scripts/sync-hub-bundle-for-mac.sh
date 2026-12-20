#!/usr/bin/env bash
# 맥 네이티브 앱(SmartQMac) HubBundle 준비 — 내장 허브 서버+UI+Node
# 맥미니에서 Archive / TestFlight 전에 실행 (mac-testflight-upload.sh 가 자동 호출)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
DEST="$ROOT/apple/SmartQMac/HubBundle"

echo "==> 허브 UI·서버 빌드"
npm run build:hub
npm run build:server

echo "==> HubBundle 구성 → $DEST"
rm -rf "$DEST"
mkdir -p "$DEST"

cp -R dist-hub "$DEST/dist-hub"
cp -R dist-server "$DEST/dist-server"

# 서버 production 의존성만 설치
cp package.json package-lock.json "$DEST/"
(
  cd "$DEST"
  npm ci --omit=dev --ignore-scripts
  # Electron 등 데스크톱 런타임은 번들에서 제외
  rm -rf node_modules/electron node_modules/electron-builder \
    node_modules/app-builder-bin node_modules/app-builder-lib \
    node_modules/@electron 2>/dev/null || true
)

NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" ]]; then
  echo "오류: node 가 PATH에 없습니다. Node 20+ 설치 후 다시 실행하세요." >&2
  exit 1
fi
cp "$NODE_BIN" "$DEST/node"
chmod +x "$DEST/node"

cat > "$DEST/README.txt" <<EOF
SmartQ HubBundle (맥 단일 앱 내장 허브)
생성(UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)
node: $($DEST/node -v 2>/dev/null || echo unknown)
EOF

# gitkeep 유지용으로 폴더는 커밋 대상에서 제외됨
echo "==> 완료"
du -sh "$DEST" || true
