#!/usr/bin/env bash
# 맥 네이티브 앱(SmartQMac) HubBundle 준비 — 내장 허브 서버+UI+공식 Node
# 맥미니에서 Archive / TestFlight 전에 실행 (mac-testflight-upload.sh 가 자동 호출)
#
# Homebrew node 를 그대로 복사하면 Cellar 동적 라이브러리에 묶여
# App Sandbox 안에서 SIGABRT(terminationStatus 6)로 바로 죽습니다.
# 그래서 nodejs.org 공식 바이너리(시스템 라이브러리만 링크)를 넣습니다.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
DEST="$ROOT/apple/SmartQMac/HubBundle"
NODE_VERSION="${SMARTQ_EMBEDDED_NODE_VERSION:-22.14.0}"
CACHE_DIR="${SMARTQ_NODE_CACHE:-$ROOT/.cache/node-dist}"

echo "==> 허브 UI·서버 빌드"
npm run build:hub
npm run build:server

echo "==> HubBundle 구성 → $DEST"
rm -rf "$DEST"
mkdir -p "$DEST" "$CACHE_DIR"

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

ARCH_RAW="$(uname -m)"
case "$ARCH_RAW" in
  arm64|aarch64) NODE_ARCH="arm64" ;;
  x86_64|amd64) NODE_ARCH="x64" ;;
  *)
    echo "오류: 지원하지 않는 아키텍처: $ARCH_RAW" >&2
    exit 1
    ;;
esac

TARBALL="node-v${NODE_VERSION}-darwin-${NODE_ARCH}.tar.gz"
TARBALL_PATH="$CACHE_DIR/$TARBALL"
DIST_URL="https://nodejs.org/dist/v${NODE_VERSION}/$TARBALL"

if [[ ! -f "$TARBALL_PATH" ]]; then
  echo "==> 공식 Node 다운로드: $DIST_URL"
  curl -fsSL "$DIST_URL" -o "$TARBALL_PATH"
fi

EXTRACT_DIR="$CACHE_DIR/node-v${NODE_VERSION}-darwin-${NODE_ARCH}"
rm -rf "$EXTRACT_DIR"
mkdir -p "$EXTRACT_DIR"
tar -xzf "$TARBALL_PATH" -C "$CACHE_DIR"
if [[ ! -x "$EXTRACT_DIR/bin/node" ]]; then
  echo "오류: Node 압축 해제 실패 ($EXTRACT_DIR/bin/node)" >&2
  exit 1
fi

cp "$EXTRACT_DIR/bin/node" "$DEST/node"
chmod +x "$DEST/node"
xattr -cr "$DEST/node" 2>/dev/null || true

# 샌드박스 부모 앱에서 Process로 띄울 수 있게 inherit entitlements로 서명
# (Archive/Export 단계에서 배포 인증서로 다시 서명됨 — project.yml postCompileScripts 참고)
NODE_ENTITLEMENTS="$ROOT/apple/SmartQMac/HubNode.entitlements"
SIGN_ID="${HUB_NODE_CODESIGN_IDENTITY:-}"
if [[ -z "$SIGN_ID" ]]; then
  # Apple Distribution 우선, 없으면 Development
  SIGN_ID="$(security find-identity -v -p codesigning 2>/dev/null | python3 -c '
import sys,re
text=sys.stdin.read()
for pat in [r"\"(Apple Distribution:[^\"]+)\"", r"\"(Apple Development:[^\"]+)\""]:
    m=re.search(pat, text)
    if m:
        print(m.group(1)); break
' || true)"
fi
if [[ -n "$SIGN_ID" && -f "$NODE_ENTITLEMENTS" ]]; then
  echo "==> HubBundle/node 코드사인 ($SIGN_ID)"
  codesign --force --options runtime --sign "$SIGN_ID" --entitlements "$NODE_ENTITLEMENTS" "$DEST/node"
  codesign -dv --verbose=2 "$DEST/node" 2>&1 | head -12 || true
  echo "==> node 링크 확인 (Homebrew 경로가 없어야 함)"
  otool -L "$DEST/node" 2>/dev/null | head -20 || true
else
  echo "경고: node 서명 신원/entitlements를 찾지 못함 — Archive 시 Xcode 서명을 따릅니다."
fi

cat > "$DEST/README.txt" <<EOF
SmartQ HubBundle (맥 단일 앱 내장 허브)
생성(UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)
node: $($DEST/node -v 2>/dev/null || echo unknown) (공식 v${NODE_VERSION} darwin-${NODE_ARCH})
EOF

echo "==> 완료"
du -sh "$DEST" || true
