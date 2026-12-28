#!/usr/bin/env bash
# SmartQ 터미널 검증 스크립트
# - 타입체크
# - 프로토콜 단위 검증
# - 허브 서버 기동 후 HTTP API 스모크 (1·2단계)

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

echo "==> 3) 프로토콜·가져오기 단위 검증"
npm run test:protocol
npx tsx scripts/verify-ai-import.ts
(unset SMARTQ_AI_API_KEY; npm run test:suggestions)
(unset SMARTQ_AI_API_KEY; npm run test:golock)
npm run test:song
npm run test:swift-sdk
npm run test:upload-secret

echo "==> 4) 허브 서버 기동"
# 잔여 프로세스 정리
if command -v fuser >/dev/null 2>&1; then
  fuser -k "${PORT}/tcp" >/dev/null 2>&1 || true
fi
pkill -f 'tsx server/index' >/dev/null 2>&1 || true
pkill -f 'server/index.ts' >/dev/null 2>&1 || true
sleep 0.5

# 검증용 깨끗한 데이터
rm -f "$SMARTQ_DATA_DIR/cuesheet.json"
rm -rf "$SMARTQ_DATA_DIR/backups"
mkdir -p "$SMARTQ_DATA_DIR/backups"

npx tsx server/index.ts > /tmp/smartq-verify-server.log 2>&1 &
SERVER_PID=$!
cleanup() {
  kill "$SERVER_PID" >/dev/null 2>&1 || true
  wait "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT

echo "    PID=$SERVER_PID, 준비 대기..."
READY=0
for i in $(seq 1 50); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "서버가 조기 종료되었습니다:"
    cat /tmp/smartq-verify-server.log
    exit 1
  fi
  # 2단계 필드(settings)가 보일 때까지 대기 — 구 프로세스 오인 방지
  if STATUS_PROBE="$(curl -sf "http://127.0.0.1:${PORT}/api/status" 2>/dev/null)" \
    && echo "$STATUS_PROBE" | grep -q '"settings"'; then
    READY=1
    break
  fi
  sleep 0.25
done
if [[ "$READY" != "1" ]]; then
  echo "서버 준비 실패:"
  cat /tmp/smartq-verify-server.log
  exit 1
fi

curl -sf "http://127.0.0.1:${PORT}/health" | grep -q '"ok":true'
echo "    health OK"

echo "==> 5) HTTP API 스모크 (1단계)"
STATUS="$(curl -sf "http://127.0.0.1:${PORT}/api/status")"
echo "$STATUS" | grep -q '"port":'
echo "$STATUS" | grep -q '"cueSheet":'
echo "$STATUS" | grep -q '"settings":'
echo "$STATUS" | grep -q '"connectionLamps":'

GO="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/go" -H 'Content-Type: application/json' -d '{}')"
echo "$GO" | grep -q '"ok":true'
echo "$GO" | grep -q '"executeAt":'
echo "$GO" | grep -q '"goLockSec":'

PREV="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/prev" -H 'Content-Type: application/json' -d '{}')"
echo "$PREV" | grep -q '"ok":true'

GOTO="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/goto/cue_001" -H 'Content-Type: application/json' -d '{}')"
echo "$GOTO" | grep -q '"currentCueId":"cue_001"'

echo "==> 6) 2단계 제어기 API"
MODE="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/mode" -H 'Content-Type: application/json' -d '{"mode":"REHEARSAL"}')"
echo "$MODE" | grep -q '"showMode":"REHEARSAL"'

OFFSET="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/offset" -H 'Content-Type: application/json' -d '{"minutes":1}')"
echo "$OFFSET" | grep -q '"scheduleOffsetSec":'

SKIP="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/skip/cue_002" -H 'Content-Type: application/json' -d '{"skipped":true}')"
echo "$SKIP" | grep -q '"skipped":true'

AUTO="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/auto-follow" -H 'Content-Type: application/json' -d '{"paused":true}')"
echo "$AUTO" | grep -q '"autoFollowPaused":true'

LOCK="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/settings" -H 'Content-Type: application/json' -d '{"goLockSec":2}')"
echo "$LOCK" | grep -q '"goLockSec":2'

UNDO="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/undo" -H 'Content-Type: application/json' -d '{}')"
echo "$UNDO" | grep -q '"cueSheet":'

# LIVE 잠금: 삭제 거부
curl -sf -X POST "http://127.0.0.1:${PORT}/api/mode" -H 'Content-Type: application/json' -d '{"mode":"LIVE"}' >/dev/null
LIVE_DEL_CODE="$(curl -s -o /tmp/smartq-live-del.json -w '%{http_code}' -X DELETE "http://127.0.0.1:${PORT}/api/cues/cue_004")"
test "$LIVE_DEL_CODE" = "400"
grep -q 'LIVE' /tmp/smartq-live-del.json

# 리허설로 복귀 후 PANIC
curl -sf -X POST "http://127.0.0.1:${PORT}/api/mode" -H 'Content-Type: application/json' -d '{"mode":"REHEARSAL"}' >/dev/null
PANIC="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/panic" -H 'Content-Type: application/json' -d '{"reason":"verify"}')"
echo "$PANIC" | grep -q '"ok":true'

echo "==> 7) 3단계 API (점프·배너·CSV가져오기·검증·QR·stage-display)"
curl -sf -X POST "http://127.0.0.1:${PORT}/api/mode" -H 'Content-Type: application/json' -d '{"mode":"REHEARSAL"}' >/dev/null

JUMP="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/jump/cue_003" -H 'Content-Type: application/json' -d '{}')"
echo "$JUMP" | grep -q '"currentCueId":"cue_003"'

BANNER="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/stage-banner" -H 'Content-Type: application/json' -d '{"text":"검증 배너","level":"urgent"}')"
echo "$BANNER" | grep -q '검증 배너'

IMPORT="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/import/preview" -F "file=@${ROOT}/scripts/fixtures/sample-cues.csv")"
echo "$IMPORT" | grep -q '"ok":true'
echo "$IMPORT" | grep -q 'local-table'

# OpenAI 키 없음 상태로 맞춤(실행 중 서버 process.env 포함)
curl -sf -X PUT "http://127.0.0.1:${PORT}/api/ai-key" -H 'Content-Type: application/json' -d '{"apiKey":""}' >/dev/null
unset SMARTQ_AI_API_KEY || true

# 이미지·깨진 표: CSV 오류에 AI 키 오안내가 섞이지 않는지
PNG_TMP="$(mktemp /tmp/smartq-import-XXXX.png)"
printf '\x89PNG\r\n\x1a\n' > "$PNG_TMP"
IMG_CODE="$(curl -s -o /tmp/smartq-import-img.json -w '%{http_code}' -X POST "http://127.0.0.1:${PORT}/api/import/preview" -F "file=@${PNG_TMP};type=image/png;filename=shot.png")"
rm -f "$PNG_TMP"
test "$IMG_CODE" = "400"
grep -Eq '사진·PDF|이미지/PDF' /tmp/smartq-import-img.json
grep -Eq 'CSV·XLSX|CSV/XLSX' /tmp/smartq-import-img.json

BAD_XLSX="$(mktemp /tmp/smartq-import-XXXX.xlsx)"
echo 'not-xlsx' > "$BAD_XLSX"
BAD_CODE="$(curl -s -o /tmp/smartq-import-bad.json -w '%{http_code}' -X POST "http://127.0.0.1:${PORT}/api/import/preview" -F "file=@${BAD_XLSX};filename=broken.xlsx")"
rm -f "$BAD_XLSX"
test "$BAD_CODE" = "400"
grep -Eq '표에서 큐 행을 찾지 못했습니다|표 파일 파싱 실패' /tmp/smartq-import-bad.json
! grep -Eq 'SMARTQ_AI_API_KEY|AI 키' /tmp/smartq-import-bad.json

# OpenAI 키 폼 API — 키 문자열은 응답에 없어야 함
AI_GET="$(curl -sf "http://127.0.0.1:${PORT}/api/ai-key")"
echo "$AI_GET" | grep -q '"provider":"openai"'
echo "$AI_GET" | grep -q '"configured":false'
! echo "$AI_GET" | grep -Eq 'sk-|apiKey":"'
AI_PUT="$(curl -sf -X PUT "http://127.0.0.1:${PORT}/api/ai-key" -H 'Content-Type: application/json' -d '{"apiKey":"sk-verify-only"}')"
echo "$AI_PUT" | grep -q '"configured":true'
! echo "$AI_PUT" | grep -q 'sk-verify-only'
test -f "$SMARTQ_DATA_DIR/secrets/openai-api-key"
AI_CLEAR="$(curl -sf -X PUT "http://127.0.0.1:${PORT}/api/ai-key" -H 'Content-Type: application/json' -d '{"apiKey":""}')"
echo "$AI_CLEAR" | grep -q '"configured":false'
! test -f "$SMARTQ_DATA_DIR/secrets/openai-api-key"

VAL="$(curl -sf -X POST "http://127.0.0.1:${PORT}/api/media/validate" -H 'Content-Type: application/json' -d '{"monitors":[{"displayId":1,"role":"output"},{"displayId":1,"role":"stage"}]}')"
echo "$VAL" | grep -q '"issues"'

QR="$(curl -sf "http://127.0.0.1:${PORT}/api/stage-qr")"
echo "$QR" | grep -q 'data:image/png'

# /stage-display 는 리다이렉트(3xx) 또는 위치 헤더
STAGE_CODE="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/stage-display")"
test "$STAGE_CODE" = "302" -o "$STAGE_CODE" = "301"

echo "==> 8) SDK 4파트 시뮬 스모크"
npm run test:sdk

echo "==> 9) JSON 백업 파일 확인"
test -f "$SMARTQ_DATA_DIR/cuesheet.json"
ls "$SMARTQ_DATA_DIR/backups"/cuesheet_*.json >/dev/null

echo "==> 검증 통과"
