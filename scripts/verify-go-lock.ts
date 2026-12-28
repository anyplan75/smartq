/**
 * GO 잠금·마지막 큐 검증
 * 임시 폴더와 빈 포트로 허브를 따로 켜므로, 켜져 있는 허브나 실제 큐시트를 건드리지 않습니다.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { CueSheetBackup } from '../server/backup.js';
import { ClientRegistry } from '../server/clients.js';
import { CueSheetStore } from '../server/cuesheet-store.js';
import { HubEngine } from '../server/hub-engine.js';
import type { HubStatus } from '../shared/types.js';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function withEngine(run: (engine: HubEngine) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartq-golock-'));
  try {
    run(new HubEngine(new ClientRegistry(), new CueSheetStore(new CueSheetBackup(dir)), 0));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** 잠금 중에도 GO 말고는 모두 바로 되어야 합니다. */
function checkOnlyGoIsLocked(): void {
  const actions: Array<[string, (e: HubEngine) => void, (s: HubStatus) => boolean]> = [
    ['PANIC', (e) => e.panic(), (s) => s.lastPanicAt !== null],
    ['UNDO', (e) => e.undo(), (s) => s.cueSheet.currentCueId === 'cue_001'],
    ['이전 큐', (e) => e.prev(), (s) => s.cueSheet.currentCueId === 'cue_001'],
    ['큐 선택', (e) => e.goto('cue_004'), (s) => s.cueSheet.currentCueId === 'cue_004'],
    ['점프', (e) => e.jumpTo('cue_003'), (s) => s.cueSheet.currentCueId === 'cue_003'],
    ['SKIP', (e) => e.skip('cue_003'), (s) => s.cueSheet.cues.some((c) => c.skipped)],
    ['자동진행 ON', (e) => e.setAutoFollowPaused(false), (s) => !s.settings.autoFollowPaused],
    ['자동진행 일시정지', (e) => e.setAutoFollowPaused(true), (s) => s.settings.autoFollowPaused],
    ['LIVE 전환', (e) => e.setMode('LIVE'), (s) => s.settings.showMode === 'LIVE'],
    ['무대 배너', (e) => e.setStageBanner('안내'), (s) => s.stageBanner?.text === '안내'],
    ['서버 안의 자동진행 GO', (e) => e.go(), (s) => s.firedCueId === 'cue_002'],
  ];
  for (const [name, act, done] of actions) {
    withEngine((e) => {
      assert.equal(e.requestGo().ok, true);
      assert.ok(e.status().goLockRemainMs > 0, `${name}: 잠겨 있어야 시험이 됩니다`);
      act(e);
      assert.ok(done(e.status()), `${name}: 잠금 중에도 되어야 합니다`);
      assert.equal(e.requestGo().locked, true, `${name}: 잠금은 그대로여야 합니다`);
    });
  }
  console.log(`verify-go-lock: 잠금 중 다른 동작 ${actions.length}/${actions.length}`);
}

function checkRejectChangesNothing(): void {
  withEngine((e) => {
    e.requestGo();
    const before = e.status();
    for (const again of [e.requestGo(), e.requestGo('cue_003')]) {
      assert.equal(again.ok, false);
      assert.equal(again.locked, true);
      assert.match(again.error ?? '', /방금 GO가 나가/);
    }
    const after = e.status();
    assert.equal(after.cueSheet.version, before.cueSheet.version);
    assert.equal(after.lastGoAt, before.lastGoAt);
    assert.equal(after.firedCueId, 'cue_001');
    e.undo();
    assert.equal(e.status().canUndo, false, '거절된 GO가 UNDO 이력에 남으면 안 됩니다');
  });
}

function checkLastCue(): void {
  const toEnd = (e: HubEngine) => {
    e.goto('cue_004');
    assert.equal(e.status().nextGoCueId, 'cue_004', '마지막 큐는 보낼 수 있어야 합니다');
    assert.equal(e.go().cue?.id, 'cue_004');
    assert.equal(e.status().nextGoCueId, null);
    assert.equal(e.status().firedCueId, 'cue_004');
  };
  const cases: Array<[string, string | null, (e: HubEngine) => void]> = [
    ['그대로', null, () => undefined],
    ['UNDO', 'cue_004', (e) => e.undo()],
    ['이전 큐', 'cue_003', (e) => e.prev()],
    ['마지막 큐 다시 선택', 'cue_004', (e) => e.goto('cue_004')],
    ['처음 큐 선택', 'cue_001', (e) => e.goto('cue_001')],
    ['뒤에 큐 추가', 'cue_new', (e) => e.addCue({ id: 'cue_new' })],
    ['마지막 큐를 SKIP', null, (e) => e.skip('cue_004')],
    ['PANIC', null, (e) => e.panic()],
  ];
  for (const [name, expected, act] of cases) {
    withEngine((e) => {
      toEnd(e);
      act(e);
      assert.equal(e.status().nextGoCueId, expected, `마지막 큐 뒤 ${name}: 화면`);
      const go = e.go();
      assert.equal(go.cue?.id ?? null, expected, `마지막 큐 뒤 ${name}: GO`);
      if (expected === null) assert.match(go.error ?? '', /다음 큐가 없습니다/);
    });
  }
  withEngine((e) => {
    e.goto('cue_003');
    e.go();
    e.skip('cue_004');
    assert.equal(e.status().nextGoCueId, null);
    assert.equal(e.go().ok, false, '남은 큐가 모두 SKIP이면 첫 큐로 돌아가 나가면 안 됩니다');
  });
  console.log(`verify-go-lock: 마지막 큐 뒤 상태 ${cases.length + 1}/${cases.length + 1}`);
}

async function checkTwoDevices(): Promise<void> {
  const probe = http.createServer();
  const port = await new Promise<number>((resolve) => {
    probe.listen(0, '127.0.0.1', () => resolve((probe.address() as AddressInfo).port));
  });
  await new Promise((r) => probe.close(r));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartq-golock-hub-'));
  Object.assign(process.env, {
    SMARTQ_PORT: String(port),
    SMARTQ_HOST: '127.0.0.1',
    SMARTQ_DATA_DIR: dataDir,
    SMARTQ_MEDIA_DIR: path.join(dataDir, 'media'),
    SMARTQ_HUB_TOKEN: '',
    SMARTQ_WATCHER_URL: '',
  });
  const { startHubServer } = await import('../server/index.js');
  const hub = await startHubServer();
  const post = async (url: string, body: unknown = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}/api${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { code: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const status = async () =>
    (await (await fetch(`http://127.0.0.1:${port}/api/status`)).json()) as HubStatus;
  const bothGo = async () => {
    const results = await Promise.all([post('/go'), post('/go')]);
    assert.deepEqual(results.map((r) => r.code).sort(), [200, 409]);
    const rejected = results.find((r) => r.code === 409)?.body;
    assert.equal(rejected?.locked, true);
    assert.equal(typeof rejected?.error, 'string');
  };

  try {
    assert.equal((await status()).settings.goLockSec, 1.5, '기본 잠금은 1.5초');
    await bothGo();
    const locked = await status();
    assert.equal(locked.cueSheet.currentCueId, 'cue_002', '동시에 눌러도 한 칸만 넘어가야 합니다');
    assert.ok(locked.goLockRemainMs > 0 && locked.goLockRemainMs <= 1500);

    await wait(locked.goLockRemainMs - 300);
    assert.equal((await post('/go')).code, 409, '1.5초가 되기 전에는 거절');
    await wait((await status()).goLockRemainMs + 20);
    await bothGo();
    assert.equal((await status()).cueSheet.currentCueId, 'cue_003');

    // 화면의 GO잠금 값을 바꾸면 이미 걸린 잠금에도 바로 적용
    await post('/settings', { goLockSec: 3 });
    assert.ok((await status()).goLockRemainMs > 2000);
    await post('/settings', { goLockSec: 0.5 });
    await wait(520);
    assert.equal((await post('/go')).code, 200);

    // 마지막 큐를 두 기기에서 동시에
    await wait(520);
    await bothGo();
    await wait(520);
    const end = await status();
    assert.equal(end.firedCueId, 'cue_004');
    assert.equal(end.nextGoCueId, null);
    const extra = await post('/go');
    assert.equal(extra.code, 400);
    assert.match(String(extra.body.error), /다음 큐가 없습니다/);
    assert.equal((await status()).lastGoAt, end.lastGoAt, '마지막 큐가 또 나가면 안 됩니다');
  } finally {
    await hub.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log('verify-go-lock: 두 기기 동시 GO 한 칸 OK');
}

checkOnlyGoIsLocked();
checkRejectChangesNothing();
checkLastCue();
checkTwoDevices()
  .then(() => {
    console.log('verify-go-lock: OK');
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
