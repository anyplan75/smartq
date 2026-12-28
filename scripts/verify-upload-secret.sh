#!/usr/bin/env bash
# 업로드 스크립트가 서명 키체인 암호를 하위 프로그램이나 중간 파일에 남기지 않는지 시험합니다.
# 가짜 암호·가짜 HOME·가짜 도구만 씁니다. 실제 키체인·열쇠·업로드에는 닿지 않습니다.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/smartq-upload-secret.XXXXXX")"
trap 'rm -rf "$T"' EXIT

FAKE="fake-keychain-value-$$-$RANDOM"
export STUB_DIR="$T/state"
SIGNING="$T/home/.appstoreconnect/signing"
KEYS="$T/home/.appstoreconnect/private_keys"
mkdir -p "$T/bin" "$T/repo/scripts/lib" "$T/repo/node_modules" "$T/repo/apple" "$SIGNING" "$KEYS"
printf 'ASC_KEY_ID=FAKEKEY\nASC_ISSUER_ID=00000000-fake\n' > "$KEYS/fake.txt"
: > "$KEYS/AuthKey_FAKEKEY.p8"

cp "$ROOT"/scripts/{ios-testflight-upload,mac-testflight-upload,package-mac-hub}.sh "$T/repo/scripts/"
cp "$ROOT/scripts/lib/signing-keychain.sh" "$T/repo/scripts/lib/"

# 가짜 도구: 받은 환경변수와 인자를 파일에 적습니다 (Xcode가 중간 파일에 적는 것을 흉내).
cat > "$T/bin/stub" <<'STUB'
#!/usr/bin/env bash
name="$(basename "$0")"
{ echo "args: $*"; env; } > "$STUB_DIR/seen/$name-$$"
mode="$(cat "$STUB_DIR/mode")"
case "$name" in
  uname) echo Darwin ;;
  security)
    case "$*" in
      "lock-keychain "*) echo locked > "$STUB_DIR/keychain" ;;
      "list-keychains -d user") cat "$STUB_DIR/search-list" ;;
      "list-keychains -d user -s "*) shift 4; printf '    "%s"\n' "$@" > "$STUB_DIR/search-list" ;;
    esac ;;
  xcodebuild)
    cp "$STUB_DIR/keychain" "$STUB_DIR/keychain-during-build"
    if [[ "$1" == archive ]]; then
      [[ "$mode" != hang ]] || sleep 3
      [[ "$mode" != archive-fail ]] || exit 65
    fi
    while [[ $# -gt 0 ]]; do
      if [[ "$1" == -exportPath ]]; then : > "$2/SmartQ.ipa"; : > "$2/SmartQ.pkg"; fi
      shift
    done ;;
  xcrun) [[ "$mode" != upload-fail ]] || exit 1 ;;
  npx)
    cp "$STUB_DIR/keychain" "$STUB_DIR/keychain-during-build"
    [[ "$mode" != archive-fail ]] || exit 1 ;;
esac
exit 0
STUB
chmod +x "$T/bin/stub"
for tool in uname security xcodebuild xcrun xcodegen npm npx sync-bundle; do
  ln -s stub "$T/bin/$tool"
done
printf '#!/usr/bin/env bash\nsync-bundle\n' > "$T/repo/scripts/sync-hub-bundle-for-mac.sh"

# 가짜 잠금 해제 스크립트: 암호가 맞을 때만 열립니다. 실제 것처럼 검색 목록도 바꿉니다.
cat > "$SIGNING/unlock.sh" <<UNLOCK
#!/usr/bin/env bash
set -euo pipefail
PASS="\${SIGNING_KEYCHAIN_PASS:?}"
[[ "\$PASS" == "$FAKE" ]] || exit 1
echo open > "\$STUB_DIR/keychain"
printf '    "%s"\n' "$SIGNING/signing.keychain-db" "/fake/login.keychain-db" > "\$STUB_DIR/search-list"
UNLOCK
chmod +x "$SIGNING/unlock.sh"

fail() { echo "실패: $CASE — $1" >&2; tail -20 "$T/log" >&2; exit 1; }
reset() {
  rm -rf "$STUB_DIR" "$T/repo/build"
  mkdir -p "$STUB_DIR/seen"
  echo "$1" > "$STUB_DIR/mode"
  echo locked > "$STUB_DIR/keychain"
  printf '    "%s"\n' "/fake/login.keychain-db" "/fake/내 키체인.keychain-db" > "$STUB_DIR/search-list"
  cp "$STUB_DIR/search-list" "$T/search-list-before"
}
start() { # 스크립트 암호
  env HOME="$T/home" PATH="$T/bin:$PATH" SIGNING_KEYCHAIN_PASS="$2" \
    bash "$T/repo/scripts/$1" > "$T/log" 2>&1
}
# 찾은 파일 이름을 출력합니다. grep은 없는 폴더가 섞이면 찾고도 오류 코드를 내므로 출력으로만 판단합니다.
leaked() { grep -rlF -e "$FAKE" -e "SIGNING_KEYCHAIN_PASS=" "$STUB_DIR" "$T/repo/build" "$T/log" 2>/dev/null || true; }
check_closed() {
  if [[ -n "$(leaked)" ]]; then fail "암호나 변수 이름이 남음: $(leaked | tr '\n' ' ')"; fi
  [[ "$(cat "$STUB_DIR/keychain")" == locked ]] || fail "키체인이 열린 채로 끝남"
  cmp -s "$STUB_DIR/search-list" "$T/search-list-before" || fail "검색 목록이 원래대로 돌아오지 않음"
}

# 시험이 노출을 정말 잡아내는지 먼저 확인
CASE="시험 자체 점검"; reset ok; : > "$T/log"
SIGNING_KEYCHAIN_PASS="$FAKE" "$T/bin/xcodebuild" archive
[[ -n "$(leaked)" ]] || fail "일부러 남긴 값을 찾지 못함"

for script in ios-testflight-upload.sh mac-testflight-upload.sh package-mac-hub.sh; do
  for mode in ok archive-fail upload-fail; do
    [[ "$script $mode" != "package-mac-hub.sh upload-fail" ]] || continue
    CASE="$script / $mode"; reset "$mode"; code=0
    start "$script" "$FAKE" || code=$?
    if [[ "$mode" == ok ]]; then
      [[ "$code" == 0 ]] || fail "정상 실행인데 종료 코드 $code"
    else
      [[ "$code" != 0 ]] || fail "실패를 성공으로 끝냄"
    fi
    [[ "$(cat "$STUB_DIR/keychain-during-build" 2>/dev/null)" == open ]] || fail "빌드할 때 키체인이 열려 있지 않음"
    check_closed
    echo "  OK $CASE"
  done

  CASE="$script / 틀린 암호"; reset ok
  if start "$script" "wrong-value"; then fail "열지 못했는데 계속 진행함"; fi
  [[ ! -e "$STUB_DIR/keychain-during-build" ]] || fail "열지 못했는데 빌드를 시작함"
  check_closed
  echo "  OK $CASE"
done

for script in ios-testflight-upload.sh mac-testflight-upload.sh; do
  CASE="$script / 암호 없음"; reset ok
  if start "$script" ""; then fail "암호 없이 계속 진행함"; fi
  [[ ! -e "$STUB_DIR/keychain-during-build" ]] || fail "암호 없이 빌드를 시작함"
  echo "  OK $CASE"
done

CASE="ios-testflight-upload.sh / 중간에 중단(TERM)"; reset hang
env HOME="$T/home" PATH="$T/bin:$PATH" SIGNING_KEYCHAIN_PASS="$FAKE" \
  bash "$T/repo/scripts/ios-testflight-upload.sh" > "$T/log" 2>&1 &
pid=$!
for _ in $(seq 1 100); do [[ -e "$STUB_DIR/keychain-during-build" ]] && break; sleep 0.1; done
[[ "$(cat "$STUB_DIR/keychain")" == open ]] || fail "중단 전에 키체인이 열려 있지 않음"
kill -TERM "$pid"
code=0; wait "$pid" || code=$?
[[ "$code" == 143 ]] || fail "중단했는데 종료 코드 $code"
check_closed
echo "  OK $CASE"

echo "업로드 스크립트 암호 노출 시험 통과"
