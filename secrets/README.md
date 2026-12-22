# 비밀 파일 폴더

이 폴더에는 API 토큰·키 등 **민감 정보를 코드 밖에** 둡니다.

- 실제 비밀 파일은 Git에 올리지 마세요 (`.gitignore`에 `secrets/*` 등록됨).
- 허브 설정은 프로젝트 루트 `.env`를 사용합니다. 템플릿은 `.env.example`입니다.
- `SMARTQ_HUB_TOKEN`처럼 토큰이 필요하면 `.env`에만 적습니다.
- OpenAI 사진·PDF 키: 관제 UI 「OpenAI 키」폼 → `data/secrets/openai-api-key`(또는 맥 앱 Application Support `…/SmartQ/data/secrets/`). `.env`의 `SMARTQ_AI_API_KEY`도 가능.
