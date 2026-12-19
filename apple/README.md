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

- **iOS**: `ShowClient.swift` 파트 클라이언트 (조명/인터컴/음향/영상)
- **Mac**: 허브 HTTP 제어기(GO/PREV/PANIC) + ShowClient 모니터

SDK 원본은 `../sdk/ShowClient.swift`를 프로젝트에 포함합니다.

## TestFlight

```bash
# 저장소 루트에서
./scripts/ios-testflight-upload.sh
./scripts/mac-testflight-upload.sh
```

ASC API 키는 `~/.appstoreconnect/private_keys/` (커밋 금지).
