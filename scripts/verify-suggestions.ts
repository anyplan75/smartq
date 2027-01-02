/**
 * 제안 카드·워쳐 연결 검증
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
import {
  SuggestionBoard,
  parseSuggestionInput,
  readSuggestionTtlSec,
} from '../server/suggestions.js';
import { normalizeWatcherUrl } from '../server/watcher-link.js';
import type { HubStatus, WatcherLinkStatus } from '../shared/types.js';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await ok()) return;
    await wait(20);
  }
  assert.fail(`시간 안에 되지 않음: ${what}`);
}

function checkBoard(): void {
  const board = new SuggestionBoard(10);
  const offer = (eventId: string, code: string, cueId: string | null, now: number) =>
    board.offer({ eventId, code, message: '' }, cueId, now);

  assert.equal(offer('a', 'SONG_END_SILENCE', 'c1', 1_000).accepted, true);
  assert.deepEqual(offer('a', 'STAGE_BLACKOUT', 'c1', 1_100), { accepted: false, reason: 'DUPLICATE' });
  assert.deepEqual(offer('b', 'SONG_END_SILENCE', 'c1', 1_200), { accepted: false, reason: 'DUPLICATE' });
  assert.equal(board.visible('c1', 10_999)?.code, 'SONG_END_SILENCE');
  assert.equal(board.visible('c1', 11_000), null, '만료되면 사라져야 합니다');

  offer('c', 'SONG_END_SILENCE', 'c1', 20_000);
  assert.equal(board.visible('c2', 20_100), null, '큐가 바뀌면 사라져야 합니다');
  assert.equal(board.visible('c1', 20_200), null, '원래 큐로 돌아와도 되살아나면 안 됩니다');

  const first = offer('d', 'SONG_END_SILENCE', 'c1', 30_000);
  const second = offer('e', 'STAGE_BLACKOUT', 'c1', 30_500);
  assert.ok(first.accepted && second.accepted, '다른 신호는 새 제안으로 바뀝니다');
  assert.equal(board.dismiss(first.suggestion.id, 31_000), false, '예전 카드의 무시가 새 카드를 지우면 안 됩니다');
  assert.equal(board.dismiss(second.suggestion.id, 31_000), true);
  assert.deepEqual(offer('f', 'STAGE_BLACKOUT', 'c1', 40_999), { accepted: false, reason: 'DISMISSED' });
  assert.equal(offer('g', 'STAGE_BLACKOUT', 'c1', 41_000).accepted, true);

  board.clear(3_000, 50_000);
  assert.equal(board.visible('c1', 50_000), null);
  assert.deepEqual(offer('h', 'STAGE_LIGHT_ON', 'c1', 52_999), { accepted: false, reason: 'CUE_JUST_CHANGED' });
  assert.deepEqual(offer('i', 'STAGE_LIGHT_ON', null, 53_000), { accepted: false, reason: 'NO_NEXT_CUE' });
  assert.equal(offer('j', 'STAGE_LIGHT_ON', 'c1', 53_000).accepted, true);

  for (const code of ['EMERGENCY_BLACKOUT_SILENCE', 'FEEDBACK_DETECTED', 'toString', '']) {
    assert.throws(() => parseSuggestionInput({ eventId: 'x', code }));
  }
  assert.throws(() => parseSuggestionInput({ code: 'STAGE_BLACKOUT' }));
  assert.equal(readSuggestionTtlSec(undefined), 10);
  assert.equal(readSuggestionTtlSec('abc'), 10);
  assert.equal(readSuggestionTtlSec('1'), 3);
  assert.equal(readSuggestionTtlSec('999'), 60);
  assert.equal(normalizeWatcherUrl('192.168.0.10:43500'), 'http://192.168.0.10:43500');
  assert.equal(normalizeWatcherUrl('http://10.0.0.2:43500/context?x=1'), 'http://10.0.0.2:43500');
  assert.equal(normalizeWatcherUrl('  '), '');
  assert.throws(() => normalizeWatcherUrl('file:///etc/hosts'));
}

/** 카드에 적힌 큐와 GO로 실제 나가는 큐가 늘 같은지 여러 상황에서 봅니다. */
function checkCardMatchesGo(): void {
  const cases: Array<[string, string, (e: HubEngine, s: CueSheetStore) => void]> = [
    ['처음 상태', 'cue_001', () => undefined],
    ['GO 한 번 뒤', 'cue_002', (e) => e.go()],
    ['큐 3 선택', 'cue_003', (e) => e.goto('cue_003')],
    ['큐 3 점프', 'cue_003', (e) => e.jumpTo('cue_003')],
    ['현재 큐를 SKIP', 'cue_002', (e) => e.skip('cue_001')],
    ['다음 큐를 SKIP하고 GO', 'cue_003', (e) => { e.skip('cue_002'); e.go(); }],
    ['SKIP된 큐를 선택', 'cue_003', (e) => { e.skip('cue_002'); e.goto('cue_002'); }],
    ['현재 큐를 수정 화면에서 SKIP', 'cue_002', (e, s) => e.updateCue({ ...s.get().cues[0], skipped: true })],
    ['현재 큐가 SKIP인 큐시트 가져오기', 'cue_002', (e, s) => {
      const sheet = s.get();
      sheet.cues[0].skipped = true;
      e.applyImportedSheet(sheet);
    }],
    ['커서 없는 큐시트 가져오기', 'cue_001', (e, s) => e.applyImportedSheet({ ...s.get(), currentCueId: null })],
    ['자동진행 ON, 자동진행 큐 차례', 'cue_002', (e) => { e.setAutoFollowPaused(false); e.go(); }],
    ['자동진행 ON, 자동진행 큐를 GO한 뒤', 'cue_003', (e) => { e.setAutoFollowPaused(false); e.go(); e.go(); }],
    ['자동진행 일시정지, 자동진행 큐를 GO한 뒤', 'cue_003', (e) => { e.setAutoFollowPaused(true); e.go(); e.go(); }],
    ['UNDO 뒤', 'cue_002', (e) => { e.go(); e.go(); e.undo(); }],
    ['이전 큐로', 'cue_002', (e) => { e.go(); e.go(); e.prev(); }],
  ];
  const realNow = Date.now;
  for (const [name, expected, prepare] of cases) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartq-card-'));
    try {
      const store = new CueSheetStore(new CueSheetBackup(dir));
      const engine = new HubEngine(new ClientRegistry(), store, 0);
      prepare(engine, store);
      // GO 직후 제안을 받지 않는 시간을 건너뜁니다.
      Date.now = () => realNow() + 60_000;
      const result = engine.suggest({ eventId: name, code: 'SONG_END_SILENCE', message: '' });
      assert.equal(result.accepted, true, name);
      assert.equal(engine.status().suggestion?.cueId, expected, `${name}: 카드`);
      assert.equal(engine.go().cue?.id, expected, `${name}: GO`);
    } finally {
      Date.now = realNow;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(`verify-suggestions: 카드와 GO 큐 일치 ${cases.length}/${cases.length}`);
}

async function checkHub(): Promise<void> {
  let mode: 'ok' | 'hang' = 'ok';
  const cueNumbers: string[] = [];
  const watcher = http.createServer((req, res) => {
    if (mode === 'hang') return;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/context') {
        cueNumbers.push((JSON.parse(Buffer.concat(chunks).toString()) as { cue_number: string }).cue_number);
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, sensors: [] }));
    });
  });
  const listen = (server: http.Server) =>
    new Promise<number>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    });
  const watcherPort = await listen(watcher);
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((r) => probe.close(r));

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartq-suggest-'));
  Object.assign(process.env, {
    SMARTQ_PORT: String(port),
    SMARTQ_HOST: '127.0.0.1',
    SMARTQ_DATA_DIR: dataDir,
    SMARTQ_MEDIA_DIR: path.join(dataDir, 'media'),
    SMARTQ_HUB_TOKEN: '',
    SMARTQ_WATCHER_URL: '',
    SMARTQ_SUGGESTION_TTL_SEC: '3',
  });
  const { startHubServer } = await import('../server/index.js');
  const hub = await startHubServer();

  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${port}/api${url}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { code: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const status = async () => (await call('GET', '/status')).body as unknown as HubStatus;
  const goWhenOpen = async (body: unknown = {}) => {
    await wait((await status()).goLockRemainMs);
    return call('POST', '/go', body);
  };
  let seq = 0;
  const suggest = (code: string) => call('POST', '/suggestions', { eventId: `evt_${(seq += 1)}`, code });

  try {
    // 제안은 큐를 움직이지 않는다
    const before = await status();
    assert.equal(before.suggestion, null);
    assert.equal((await suggest('SONG_END_SILENCE')).body.accepted, true);
    const shown = await status();
    assert.equal(shown.suggestion?.cueId, 'cue_001');
    assert.equal(shown.suggestion?.label, '곡 종료');
    assert.equal(shown.cueSheet.currentCueId, before.cueSheet.currentCueId);
    assert.equal(shown.cueSheet.version, before.cueSheet.version);
    assert.equal(shown.lastGoAt, null);
    assert.equal((await suggest('EMERGENCY_BLACKOUT_SILENCE')).code, 400);

    // 무시
    const dismissed = await call('POST', `/suggestions/${shown.suggestion?.id}/dismiss`);
    assert.equal((dismissed.body as unknown as HubStatus).suggestion, null);
    assert.equal((await suggest('SONG_END_SILENCE')).body.reason, 'DISMISSED');

    // 만료
    assert.equal((await suggest('STAGE_BLACKOUT')).body.accepted, true);
    await wait(3100);
    assert.equal((await status()).suggestion, null);

    // 큐가 바뀌면 사라짐
    assert.equal((await suggest('MOTION_ENTER')).body.accepted, true);
    await call('POST', '/goto/cue_002');
    assert.equal((await status()).suggestion, null);
    await call('POST', '/goto/cue_001');

    // 워쳐 주소는 기본 꺼짐, 저장하면 연결 확인
    assert.equal((await call('GET', '/watcher')).body.url, '');
    assert.equal((await call('PUT', '/watcher', { url: 'ftp://x' })).code, 400);
    const linked = await call('PUT', '/watcher', { url: `127.0.0.1:${watcherPort}/context` });
    assert.equal((linked.body as unknown as WatcherLinkStatus).reachable, true);
    assert.equal(linked.body.url, `http://127.0.0.1:${watcherPort}`);

    // GO → 방금 나간 큐 번호 전달, 되돌리면 이전 번호
    await wait(3100);
    assert.equal((await suggest('APPLAUSE_SURGE')).body.accepted, true);
    assert.equal((await goWhenOpen()).code, 200);
    assert.equal((await status()).suggestion, null, 'GO 뒤에는 제안이 없어야 합니다');
    assert.equal((await suggest('STAGE_LIGHT_ON')).body.reason, 'CUE_JUST_CHANGED');
    await until('큐 1 전달', () => cueNumbers.at(-1) === '1');
    await call('POST', '/undo');
    await until('되돌림 전달', () => cueNumbers.at(-1) === '-');

    // expectedCueId: 이미 넘어갔으면 거절, 없으면 예전 그대로
    assert.equal((await goWhenOpen({ expectedCueId: 'cue_001' })).code, 200);
    const second = await call('POST', '/go', { expectedCueId: 'cue_001' });
    assert.equal(second.code, 409);
    assert.equal((await status()).cueSheet.currentCueId, 'cue_002');
    assert.equal((await goWhenOpen()).code, 200);
    assert.equal((await status()).cueSheet.currentCueId, 'cue_003');
    await until('큐 2 전달', () => cueNumbers.at(-1) === '2');

    // 워쳐가 멈춰도 GO는 바로 된다
    mode = 'hang';
    await wait((await status()).goLockRemainMs);
    const started = Date.now();
    assert.equal((await call('POST', '/go', {})).code, 200);
    const tookMs = Date.now() - started;
    assert.ok(tookMs < 300, `워쳐가 멈췄을 때 GO가 ${tookMs}ms 걸림`);

    // 마지막 큐까지 진행
    assert.equal((await goWhenOpen()).code, 200);
    assert.equal((await status()).cueSheet.currentCueId, 'cue_004');
    const lastGoAt = Date.now();

    // 워쳐가 되살아나면 마지막 번호가 다시 간다
    await wait(200);
    mode = 'ok';
    await until('큐 4 재전송', () => cueNumbers.at(-1) === '4', 8000);

    // 3번 큐는 대기 2초 + 페이드 2초라, 기본 3초를 더해 7초 동안 제안을 받지 않는다
    assert.equal((await suggest('STAGE_LIGHT_ON')).body.reason, 'CUE_JUST_CHANGED');
    await wait(Math.max(0, lastGoAt + 7100 - Date.now()));
    assert.equal((await suggest('SONG_END_SILENCE')).body.reason, 'NO_NEXT_CUE');

    // 워쳐가 꺼져도 GO는 된다
    watcher.closeAllConnections();
    await new Promise((r) => watcher.close(r));
    await call('POST', '/goto/cue_001');
    assert.equal((await goWhenOpen()).code, 200);
    console.log(`verify-suggestions: 워쳐가 멈춘 상태의 GO 응답 ${tookMs}ms`);
  } finally {
    await hub.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

checkBoard();
checkCardMatchesGo();
checkHub()
  .then(() => {
    console.log('verify-suggestions: OK');
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
