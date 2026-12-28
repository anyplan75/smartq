# SmartQ 네이티브 앱 (맥 · 아이폰 · 아이패드)

## 확정 번들 ID

| 타깃 | 플랫폼 | 번들 ID |
| --- | --- | --- |
| `SmartQ` | iPhone + iPad (Universal) | `com.anyplan75.smartq` |
| `SmartQMac` | macOS | `com.anyplan75.smartq.mac` |

관례: `gps_trace`(`com.anyplan75.gpstrace` / `.mac`), `photo_hint`(`com.anyplan75.geuttae` / `.mac`)과 동일하게 `com.anyplan75.*` + 맥은 `.mac` 접미사.

## 생성

```bash
cd apple
xcodegen generate
open SmartQ.xcodeproj
```

팀 ID: `ZJYZ656BL8` (Automatic 서명)

## 역할

- **iOS** (`SmartQ`): 현장 GO/모니터 — 탭 3개(현장 제어 / 무대 타이머 / 파트 클라이언트)
- **Mac** (`SmartQMac`): **허브+GO 단일 앱** — 내장 Node 허브 서버 + 관제 WebView(큐 추가·AI·GO)

Archive 전: `../scripts/sync-hub-bundle-for-mac.sh` (TF 스크립트가 자동 실행)

SDK 원본은 `../sdk/ShowClient.swift`를 프로젝트에 포함합니다.
버전: Marketing `1.1.0` · Build `12`

## TestFlight

```bash
# 저장소 루트에서
# 암호는 실행하는 줄에만 붙이고 export 하지 않습니다.
SIGNING_KEYCHAIN_PASS="$(tr -d '\n' < ~/.appstoreconnect/signing/.keychain-pass)" ./scripts/ios-testflight-upload.sh
SIGNING_KEYCHAIN_PASS="$(tr -d '\n' < ~/.appstoreconnect/signing/.keychain-pass)" ./scripts/mac-testflight-upload.sh
```

스크립트는 암호를 키체인을 여는 데만 쓰고, 끝나면(실패해도) 키체인을 다시 잠급니다. 시험: `npm run test:upload-secret`

ASC API 키는 `~/.appstoreconnect/private_keys/` (커밋 금지).
