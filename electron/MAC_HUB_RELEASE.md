# SmartQ Hub 맥 설치 패키지 (서명·배포)

큐 생성·쇼 통제용 **맥 허브**를 DMG/ZIP으로 만듭니다.  
현장용 iOS/Mac 앱(TestFlight)과 별개이며, 번들 ID는 `com.anyplan75.smartq.hub` 입니다.

## 클라우드에서 끝난 것

- Electron이 내장 서버(43600) + `dist-hub` UI를 함께 기동
- `npm run build:mac-hub` / `scripts/package-mac-hub.sh`
- `electron/entitlements.mac.plist` (네트워크 서버·클라이언트)

## 맥미니에서 할 일

저장소: `/Users/anyplan/Dev/smartq` (또는 동일 클론)  
브랜치: `cursor/pro-control-ui-c4b3`

```bash
cd /Users/anyplan/Dev/smartq
git fetch origin cursor/pro-control-ui-c4b3
git checkout cursor/pro-control-ui-c4b3
git pull origin cursor/pro-control-ui-c4b3

# Developer ID 서명 (접두사 "Developer ID Application:" 넣지 말 것 — electron-builder가 자동 선택)
export CSC_NAME="JUN CHO (ZJYZ656BL8)"
export APPLE_TEAM_ID=ZJYZ656BL8

# 공증: ASC API 키(~/.appstoreconnect/private_keys) 또는 APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD
# export APPLE_API_KEY=...   # AuthKey_….p8 경로
# export APPLE_API_KEY_ID=...
# export APPLE_API_ISSUER=...

npm ci || npm install

# 서명 키체인 암호는 이 한 줄에만 붙입니다. export 하지 마세요.
# 스크립트가 키체인을 열고, 성공·실패와 상관없이 끝나면 다시 잠급니다.
SIGNING_KEYCHAIN_PASS="$(tr -d '\n' < ~/.appstoreconnect/signing/.keychain-pass)" \
  bash scripts/package-mac-hub.sh

# (권장) DMG 자체도 공증·스테이플 — 앱은 빌드 중 공증됨
# xcrun notarytool submit release/SmartQ-Hub-0.1.1-arm64.dmg --key … --key-id … --issuer … --wait
# xcrun stapler staple release/SmartQ-Hub-0.1.1-arm64.dmg
```

> **왜 `export` 하면 안 되나요?** `export`한 암호는 그 터미널에서 실행하는 모든 프로그램에 넘어갑니다.
> Xcode는 받은 환경변수를 빌드 중간 파일(DerivedData)에 그대로 적기 때문에 암호가 파일로 남습니다.
> `unlock.sh`를 직접 `source` 하지도 마세요. 키체인을 다시 잠그는 단계가 빠집니다.

산출물: `release/SmartQ-Hub-0.1.1-*.dmg` · `*.zip`  
로컬 배포 복사: `EXE/맥/SmartQ-Hub-맥-0.1.1-arm64.dmg`

### 배포 경로 (택1)

1. **Developer ID + 공증 + DMG 배포** (내부/현장 맥에 설치) — 권장 1차 · **2026-12-20 완료**  
2. **Mac App Store / TestFlight** — `com.anyplan75.smartq.hub` ASC 앱 레코드가 필요 (API 키로 앱 **생성** 불가·403 → ASC 웹에서 생성 후 업로드)

기존 TestFlight의 `com.anyplan75.smartq.mac` 은 **현장 제어기**이고, 이 허브 앱과 번들 ID가 다릅니다.

## 설치 후 큐 생성

1. SmartQ Hub.app 실행 → 제어기 UI  
2. 큐시트 **추가** 또는 **AI 가져오기**  
3. 데이터: `~/Library/Application Support/SmartQ Hub/data/`
