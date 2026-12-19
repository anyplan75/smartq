#!/usr/bin/env bash
# SmartQ 터미널 검증 스크립트
# - 타입체크
# - 프로토콜 단위 검증
# - 허브 서버 기동 후 HTTP API 스모크

set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PORT="${SMARTQ_PORT:-8080}"
export SMARTQ_PORT="$PORT"
export SMARTQ_HOST="127.0.0.1"
export SMARTQ_DATA_DIR="$ROOT/data"
export SMARTQ_HUB_TOKEN=""

echo "==> 1) 의존성 확인"
if [[ ! -d node_modules ]]; then
  npm ci || npm install
fi

echo "==> 2) 타입체크"
npm run typecheck

echo "==> 3) 프로토콜 단위 검증"
npm run test:protocol

echo "==> 4) 허브 서버 기동"
# 이전 잔여 프로세스 정리(같은 포트)
if command -v fuser >/dev/null 2>&1; then
  fuser -k "${PORT}/tcp" >/dev/null 2>&1 || true
fi

npx tsx server/index.ts > /tmp/smartq-verify-server.log 2>&1 &
SERVER_PID=$!
cleanup() {
  kill "$SERVER_PID" >/dev/null 2>&1 || true
  wait "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT

echo "    PID=$SERVER_PID, 준비 대기..."
for i in $(seq 1 40); do
  if curl -sf "http://127.0.0.1:${PORT}/health" >/dev/null; then
    break
  fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "서버가 조기 종료되었습니다:"
    cat /tmp/smartq-verify-server.log
    exit 1
  fi
  sleep 0.25
done

curl -sf "http://127.0.0.1:${PORT}/health" | grep -q '"ok":true'
echo "    health OK"

echo "==> 5) HTTP API 스모크"
STATUS="$(curl -sf "http://127.0.0.1:${PORT}/api/status")"
echo "$STATUS" | grep -q '"port":'
echo "$STATUS" | grep -q '"cueSheet":'

GO="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/go" -H 'Content-Type: application/json' -d '{}')"
echo "$GO" | grep -q '"ok":true'
echo "$GO" | grep -q '"executeAt":'

PREV="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/prev" -H 'Content-Type: application/json' -d '{}')"
echo "$PREV" | grep -q '"ok":true'

# 데모 큐 ID로 goto
GOTO="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/goto/cue_001" -H 'Content-Type: application/json' -d '{}')"
echo "$GOTO" | grep -q '"currentCueId":"cue_001"'

PANIC="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/panic" -H 'Content-Type: application/json' -d '{"reason":"verify"}')"
echo "$PANIC" | grep -q '"ok":true'

echo "==> 6) JSON 백업 파일 확인"
test -f "$SMARTQ_DATA_DIR/cuesheet.json"
ls "$SMARTQ_DATA_DIR/backups"/cuesheet_*.json >/dev/null

echo "==> 검증 통과"
