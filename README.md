# SmartQ

통합 쇼 컨트롤 **중앙 허브** + **현장 제어기** + **AI/미디어/스테이지** (1~3단계).

맥/아이패드에서 Electron + React + TypeScript + Vite 제어기 UI를 띄우고, Node.js Express + WebSocket 서버(기본 **8080**)가 로컬망 클라이언트에 JSON 명령을 보냅니다. 인터넷 없이 동작합니다.

## 빠른 시작

```bash
cp .env.example .env
npm install
npm run dev          # 서버 :8080 + UI :5173
npm run verify       # 자동 검증
```

## 주요 경로

- `shared/protocol.ts` — 통신 규격
- `shared/types.ts` — 큐시트 타입
- `server/` — 허브 서버
- `hub/` — 조작 UI
- `electron/` — 맥 앱 셸
- `전체구조안내서.md` — 구조 설명

자세한 인계는 `작업인계.md`, 에이전트 규칙은 `AGENTS.md`를 보세요.
