/**
 * 큐시트 가져오기 분기 검증
 * - CSV는 AI 키 없이 성공
 * - 깨진 표 파일은 파싱 오류 (AI 키 안내로 위장하지 않음)
 * - 이미지/PDF는 키 없을 때 이미지용 안내만
 * - OpenAI 키 로컬 파일 저장/삭제
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importWithAi } from '../server/ai-import.js';
import {
  aiSecretPath,
  isAiApiKeyConfigured,
  loadAiApiKey,
  saveAiApiKey,
} from '../server/ai-secrets.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smartq-import-'));

async function main(): Promise<void> {
  const prevKey = process.env.SMARTQ_AI_API_KEY;
  delete process.env.SMARTQ_AI_API_KEY;

  try {
    const secretDir = path.join(tmp, 'data-secret');
    assert.equal(saveAiApiKey(secretDir, 'sk-test-local').configured, true);
    assert.equal(isAiApiKeyConfigured(secretDir), true);
    assert.ok(fs.existsSync(aiSecretPath(secretDir)));
    assert.equal(process.env.SMARTQ_AI_API_KEY, 'sk-test-local');
    assert.equal(saveAiApiKey(secretDir, '').configured, false);
    assert.equal(loadAiApiKey(secretDir).configured, false);
    delete process.env.SMARTQ_AI_API_KEY;
    const csv = path.join(root, 'scripts/fixtures/sample-cues.csv');
    const table = await importWithAi({
      filePath: csv,
      mime: 'text/csv',
      originalName: 'sample-cues.csv',
    });
    assert.equal(table.ok, true);
    assert.equal(table.method, 'local-table');
    assert.ok(table.cues.length >= 3);

    const badXlsx = path.join(tmp, 'broken.xlsx');
    fs.writeFileSync(badXlsx, 'not-a-real-workbook');
    const bad = await importWithAi({
      filePath: badXlsx,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      originalName: 'broken.xlsx',
    });
    assert.equal(bad.ok, false);
    assert.equal(bad.method, 'local-table');
    assert.match(bad.error || '', /표에서 큐 행을 찾지 못했습니다|표 파일 파싱 실패/);
    assert.doesNotMatch(bad.error || '', /SMARTQ_AI_API_KEY|AI 키/);

    const png = path.join(tmp, 'shot.png');
    fs.writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const img = await importWithAi({
      filePath: png,
      mime: 'image/png',
      originalName: 'shot.png',
    });
    assert.equal(img.ok, false);
    assert.equal(img.method, 'ai');
    assert.match(img.error || '', /사진·PDF|이미지\/PDF/);
    assert.match(img.error || '', /CSV·XLSX|CSV\/XLSX/);
    assert.match(img.error || '', /OpenAI 키|SMARTQ_AI_API_KEY/);

    const weird = await importWithAi({
      filePath: png,
      mime: 'application/octet-stream',
      originalName: 'notes.txt',
    });
    assert.equal(weird.ok, false);
    assert.match(weird.error || '', /지원하지 않는 파일/);
    assert.doesNotMatch(weird.error || '', /SMARTQ_AI_API_KEY/);

    console.log('verify-ai-import: OK');
  } finally {
    if (prevKey === undefined) delete process.env.SMARTQ_AI_API_KEY;
    else process.env.SMARTQ_AI_API_KEY = prevKey;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
