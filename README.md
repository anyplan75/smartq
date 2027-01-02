# SmartQ

통합 쇼 컨트롤 허브·제어기·AI/미디어/스테이지·**SDK/시뮬레이터** (1~4단계).

맥/아이패드에서 Electron + React + TypeScript + Vite 제어기 UI를 띄우고, Node.js Express + WebSocket 서버(기본 **43600**)가 로컬망 클라이언트에 JSON 명령을 보냅니다. 인터넷 없이 동작합니다.

## 빠른 시작

```bash
cp .env.example .env
npm install
npm run build:mac-hub   # 맥에서 SmartQ Hub.app (DMG) — 큐 생성·쇼 통제
npm run verify          # 자동 검증
```

설치형 허브 서명·배포는 `electron/MAC_HUB_RELEASE.md` 참고.  
현장용 iPhone/iPad/Mac 제어 앱은 TestFlight(`apple/`)입니다.

## 주요 경로

- `shared/protocol.ts` — 통신 규격
- `shared/types.ts` — 큐시트 타입
- `server/` — 허브 서버
- `hub/` — 조작 UI
- `electron/` — 맥 앱 셸
- `전체구조안내서.md` — 구조 설명

자세한 인계는 `작업인계.md`, 에이전트 규칙은 `AGENTS.md`를 보세요.
