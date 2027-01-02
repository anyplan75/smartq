# SmartQ — 에이전트 안내

## 포트

- 원본은 `/Users/anyplan/Dev/포트배정.md` 입니다.
- 이 앱 대역은 **43600–43699** 입니다. 여는 번호: 허브 43600, 개발 화면 43630.
- Smart Score와 Smart-Watcher가 43600으로 붙습니다.
- 3000·5173·8080·9000처럼 다른 회사 앱이 흔히 쓰는 번호와, 다른 우리 앱 번호는 쓰지 않습니다.


## 시작 시 읽기 (토큰 절약)

1. `AGENTS.md` (이 파일)
2. `.cursor/rules/usage.mdc` (항상 적용 · 배포 금지·실패 중단·실기 전 문서 금지)
3. `작업인계.md`
4. `작업일지.md` **맨 위 2~3개만**
5. `전체구조안내서.md`는 **필요한 절만** grep/부분 읽기

금지: `node_modules/`, `dist*/`, `data/backups/` 전체, 비밀 파일(`.env`) 내용 출력.
배포·업로드: 사용자가 「배포해」라고 하기 전 금지 (`.cursor/hooks.json`이 셸도 차단).

## 프로젝트 한 줄

맥 중앙 허브(Electron + React + TypeScript + Vite)가 로컬망에서 쇼 큐를 통제하고, Node Express + WebSocket(기본 포트 **43600**)으로 파트 클라이언트와 JSON 프로토콜을 주고받습니다. 인터넷 없이 동작합니다.

## 핵심 경로

| 경로 | 역할 |
| --- | --- |
| `shared/protocol.ts` | WS 메시지 규격 (REGISTER, HEARTBEAT, TIME_SYNC, STANDBY, GO, ACK, PANIC…) |
| `shared/types.ts` | 큐시트·클라이언트·DEFAULT_SAFE_STATE |
| `server/` | Express HTTP API + ws 허브 엔진 + JSON 백업 |
| `hub/` | 제어기·`#/stage` 스테이지·`#/output` 미디어 출력 |
| `electron/` | 맥 허브 셸 + 외부 모니터 전체화면 |
| `server/suggestions.ts` · `server/watcher-link.ts` | 스마트 워쳐 제안 카드(큐를 움직이지 않음) · GO 한 큐 번호 전달 |
| `server/ai-import.ts` | CSV/XLSX·AI 큐시트 가져오기 |
| `sdk/show-client.ts` | TS 파트 클라이언트 SDK |
| `sdk/ShowClient.swift` | Swift 파트 클라이언트 SDK |
| `hub` `#/sim` | 4파트 시뮬레이터 UI |
| `apple/` | 네이티브 앱 (xcodegen) — iOS Universal + Mac |
| `secrets/` · `.env` | 민감정보·`SMARTQ_AI_API_KEY` (코드에 직접 넣지 않음) |
| `scripts/verify.sh` | 터미널 검증 |
| `scripts/ios-testflight-upload.sh` · `mac-testflight-upload.sh` | TestFlight 업로드 (승인 전 훅 차단) |
| `scripts/lib/signing-keychain.sh` | 서명 키체인 열기·잠그기. 암호가 Xcode 중간 파일에 남지 않게 함 |
| `.cursor/rules/usage.mdc` | 토큰·무단 배포 가드 규칙 |
| `.cursor/hooks.json` | 배포·업로드 셸 `beforeShellExecution` Deny |

## 네이티브 앱 번들 ID

| 타깃 | 번들 ID |
| --- | --- |
| iPhone+iPad | `com.anyplan75.smartq` |
| Mac | `com.anyplan75.smartq.mac` |

```bash
cd apple && xcodegen generate && open SmartQ.xcodeproj
./scripts/ios-testflight-upload.sh
./scripts/mac-testflight-upload.sh
```

ASC API 키·서명 키체인은 `~/.appstoreconnect/` (커밋 금지).

## 작업 규칙

- 한국어 설명·주석·문서
- 새 비밀은 `.env` / `secrets/` 분리, `.gitignore` 확인
- 구조가 바뀌면 `전체구조안내서.md` 갱신
- 실기 검증 후에만 `작업인계.md` · `작업일지.md` 갱신 후 PR/푸시 (`usage.mdc` 우선)
