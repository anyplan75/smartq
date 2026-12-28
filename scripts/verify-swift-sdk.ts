/**
 * Swift SDK 검증(맥에서만): 계산이 TypeScript SDK와 같은지, 실제 허브에서 박·GO·재연결이 되는지 봅니다.
 * 임시 폴더와 빈 포트를 쓰므로 켜져 있는 허브를 건드리지 않습니다.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import WebSocket from 'ws';
import { SongFollower, localNow, type SongMap, type SongState } from '../sdk/show-client.js';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** 바쁜 컴퓨터에서도 고장만 걸러 내는 한계. 정밀도는 출력된 값으로 봅니다. */
const SLOW_MS = 80;
const root = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartq-swift-'));
const tool = path.join(dir, 'check');

function beatMap(beats: number[]): SongMap {
  return {
    type: 'SONG_MAP',
    songId: 'song',
    mapVersion: 1,
    title: '시험 곡',
    durationSec: beats[beats.length - 1],
    bpm: 120,
    beats: beats.map((timeSec, i) => ({ timeSec, position: (i % 4) + 1 })),
    meters: [{ timeSec: 0, numerator: 4, denominator: 4 }],
    sections: [{ id: 'a', cueId: null, timeSec: 0, label: 'Verse' }],
  };
}

function playing(change: Partial<SongState>): SongState {
  return {
    type: 'SONG_STATE',
    songId: 'song',
    mapVersion: 1,
    playing: true,
    hubTimeMs: 0,
    positionSec: 0,
    rate: 1,
    loop: null,
    bpm: 120,
    meter: { numerator: 4, denominator: 4 },
    bar: 1,
    beat: null,
    ...change,
  };
}

function checkMath(): void {
  const pick = (from: number, to: number) => from + Math.random() * (to - from);
  const cases = Array.from({ length: 2000 }, () => {
    let at = pick(0, 2);
    const map = beatMap(Array.from({ length: 40 }, () => (at += pick(0.25, 1.1))));
    const startSec = pick(3, 12);
    return {
      map,
      state: playing({
        playing: Math.random() > 0.1,
        mapVersion: Math.random() > 0.05 ? 1 : 2,
        hubTimeMs: 1_798_455_600_000 + pick(0, 5000),
        positionSec: pick(0, 20),
        loop: Math.random() > 0.5 ? { startSec, endSec: startSec + pick(1, 8) } : null,
      }),
      hubMs: 1_798_455_600_000 + pick(0, 30_000),
      targetSec: pick(0, 25),
      afterMs: 1_798_455_600_000 + pick(-1000, 30_000),
      leadBeats: Math.floor(pick(0, 4)),
      delayMs: pick(0, 100),
    };
  });
  const file = path.join(dir, 'cases.json');
  fs.writeFileSync(file, JSON.stringify(cases));
  const answers = JSON.parse(
    execFileSync(tool, ['math', file], { encoding: 'utf8', maxBuffer: 1 << 26 }),
  ) as { position?: number; beat?: number; fire?: number }[];
  let fires = 0;
  cases.forEach((item, i) => {
    const song = new SongFollower();
    song.map = item.map;
    song.state = item.state;
    const same = (name: string, swift: number | undefined, ts: number | null) => {
      if (ts === null) assert.equal(swift, undefined, `${name} ${i}`);
      else assert.ok(Math.abs(swift! - ts) < 0.01, `${name} ${i}: Swift ${swift}, TS ${ts}`);
    };
    same('위치', answers[i].position, song.positionAt(item.hubMs));
    same('박', answers[i].beat, song.ready ? song.beatNow(item.hubMs, item) : null);
    const fire = song.ready ? song.fireMs(item.targetSec, item, item.afterMs) : null;
    same('실행 시각', answers[i].fire, fire);
    if (fire !== null) fires += 1;
  });
  console.log(`verify-swift-sdk: 계산 ${cases.length}개가 TypeScript와 같음 (실행 시각 ${fires}개)`);
}

async function freePort(): Promise<number> {
  const probe = net.createServer();
  const port = await new Promise<number>((resolve) => {
    probe.listen(0, '127.0.0.1', () => resolve((probe.address() as AddressInfo).port));
  });
  await new Promise((r) => probe.close(r));
  return port;
}

async function checkLive(): Promise<void> {
  const port = await freePort();
  Object.assign(process.env, {
    SMARTQ_PORT: String(port),
    SMARTQ_HOST: '127.0.0.1',
    SMARTQ_DATA_DIR: path.join(dir, 'data'),
    SMARTQ_HUB_TOKEN: '',
    SMARTQ_WATCHER_URL: '',
  });
  const { startHubServer } = await import('../server/index.js');
  await startHubServer();

  // 허브를 끄지 않고 이 기기의 연결만 끊어 보려고 중간에 둡니다.
  const links = new Set<net.Socket>();
  let joined = 0;
  const gate = net.createServer((near) => {
    joined += 1;
    const far = net.connect(port, '127.0.0.1');
    near.pipe(far).pipe(near);
    for (const link of [near, far]) {
      links.add(link);
      link.on('error', () => undefined);
      link.on('close', () => [near, far].forEach((other) => other.destroy()));
    }
  });
  const gatePort = await freePort();
  const openGate = () => new Promise<void>((r) => gate.listen(gatePort, '127.0.0.1', r));
  await openGate();

  const lines: { text: string; at: number }[] = [];
  const device = spawn(tool, ['live', String(gatePort)]);
  readline.createInterface(device.stdout).on('line', (text) => lines.push({ text, at: localNow() }));
  const beats = () => lines.filter((line) => line.text.startsWith('beat '));
  const count = (text: string) => lines.filter((line) => line.text === text).length;

  const score = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise((r) => score.once('open', r));
  const tell = (body: object) =>
    score.send(JSON.stringify({ msgId: 'm', sentAt: Date.now(), clientId: 'score', ...body }));
  tell({ type: 'REGISTER', part: 'SCORE', name: 'score' });
  await wait(1000);

  const begin = localNow() + 60;
  tell(beatMap(Array.from({ length: 200 }, (_, i) => i / 10)));
  const state = () => tell(playing({ hubTimeMs: begin }));
  state();
  const repeat = setInterval(state, 700);
  await wait(1000);
  const goAt = localNow() + 200;
  await fetch(`http://127.0.0.1:${port}/api/go`, { method: 'POST' });
  await wait(1000);

  const beforeCut = joined;
  gate.close();
  for (const link of links) link.destroy();
  await wait(2500);
  await openGate();
  await wait(2500);
  clearInterval(repeat);

  const seen = beats().map((line) => Number(line.text.slice(5)));
  assert.deepEqual(seen, seen.map((_, i) => i), `끊긴 동안에도 박마다 한 번씩: ${seen}`);
  assert.ok(seen.length > 65, `${seen.length}박`);
  const errors = beats().map((line) => line.at - begin - Number(line.text.slice(5)) * 100);
  const worst = Math.max(...errors.map(Math.abs));
  assert.ok(worst < SLOW_MS, `박 오차 ${worst.toFixed(1)}ms`);
  assert.equal(count('go'), 1);
  const goError = lines.find((line) => line.text === 'go')!.at - goAt;
  assert.ok(Math.abs(goError) < SLOW_MS, `GO 오차 ${goError.toFixed(1)}ms`);
  assert.equal(joined - beforeCut, 1, '다시 연결은 한 번만 해야 합니다');
  assert.equal(count('news moved'), 1, '다시 연결돼도 이어지는 재생입니다');
  tell(playing({ playing: false, positionSec: 9 }));
  await wait(150);
  const paused = beats().length;
  await wait(300);
  assert.equal(beats().length, paused, '멈추면 예약을 지워야 합니다');
  device.kill();
  console.log(
    `verify-swift-sdk: ${seen.length}박 최대 오차 ${worst.toFixed(1)}ms, GO ${goError.toFixed(1)}ms, 끊김 2.5초 뒤 재연결 OK`,
  );
}

async function main(): Promise<void> {
  if (process.platform !== 'darwin') {
    console.log('verify-swift-sdk: 맥이 아니라 건너뜀');
    return;
  }
  execFileSync(
    'xcrun',
    ['swiftc', '-swift-version', '5', '-suppress-warnings', '-parse-as-library', '-o', tool, 'sdk/ShowClient.swift', 'scripts/fixtures/swift-sdk-check.swift'],
    { cwd: root, stdio: 'inherit' },
  );
  checkMath();
  await checkLive();
  console.log('verify-swift-sdk: OK');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    process.exit();
  });
