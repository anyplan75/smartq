/**
 * OpenAI(SMARTQ_AI_API_KEY) 로컬 저장
 * - 코드/번들에 키를 넣지 않고 dataDir/secrets/ 아래 파일만 사용
 * - 환경변수 SMARTQ_AI_API_KEY 가 있으면 그걸 우선(개발 .env)
 */

import fs from 'node:fs';
import path from 'node:path';

const SECRET_DIR = 'secrets';
const SECRET_FILE = 'openai-api-key';

export function aiSecretPath(dataDir: string): string {
  return path.join(dataDir, SECRET_DIR, SECRET_FILE);
}

/** 디스크·환경변수에서 키를 읽어 process.env 에 반영. 실제 키 문자열은 반환하지 않음. */
export function loadAiApiKey(dataDir: string): { configured: boolean; source: 'env' | 'file' | 'none' } {
  const fromEnv = (process.env.SMARTQ_AI_API_KEY || '').trim();
  if (fromEnv) {
    return { configured: true, source: 'env' };
  }

  const file = aiSecretPath(dataDir);
  try {
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf8').trim();
      if (raw) {
        process.env.SMARTQ_AI_API_KEY = raw;
        return { configured: true, source: 'file' };
      }
    }
  } catch {
    /* 읽기 실패 시 미설정으로 취급 */
  }
  return { configured: false, source: 'none' };
}

export function isAiApiKeyConfigured(dataDir: string): boolean {
  return loadAiApiKey(dataDir).configured;
}

/** 키 저장(빈 문자열이면 삭제). 저장 후 process.env 즉시 갱신. */
export function saveAiApiKey(dataDir: string, apiKey: string): { configured: boolean } {
  const dir = path.join(dataDir, SECRET_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = aiSecretPath(dataDir);
  const trimmed = apiKey.trim();

  if (!trimmed) {
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {
      /* ignore */
    }
    delete process.env.SMARTQ_AI_API_KEY;
    return { configured: false };
  }

  fs.writeFileSync(file, `${trimmed}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* Windows 등 chmod 불가 환경 */
  }
  process.env.SMARTQ_AI_API_KEY = trimmed;
  return { configured: true };
}
