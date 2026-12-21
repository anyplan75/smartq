#!/usr/bin/env bash
# beforeShellExecution: TestFlight / ASC / APK 등 배포·업로드 명령 차단
# stdin JSON은 소비만 하고, 항상 deny 응답을 반환한다.
set -euo pipefail
cat >/dev/null
printf '%s\n' '{"permission":"deny","user_message":"사용자 배포 승인 필요","agent_message":"사용자가 \"배포해\"라고 명시하기 전까지 TestFlight/ASC/APK 등 배포·업로드 명령을 실행할 수 없습니다. 훅을 우회하지 마세요."}'
exit 0
