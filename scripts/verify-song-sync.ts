/**
 * 스마트 스코어 박자 전달 검증: 시계 맞추기, 계산, 예약, 허브 전달
 * 임시 폴더와 빈 포트로 허브를 따로 켜므로, 켜져 있는 허브나 실제 큐시트를 건드리지 않습니다.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import {
  HubClock,
  ON_BEAT,
  ShowClient,
  SongFollower,
  SongSync,
  localNow,
  type SongFire,
  type SongMap,
  type SongNews,
  type SongState,
} from '../sdk/show-client.js';
import type { HubStatus } from '../shared/types.js';

/** 바쁜 컴퓨터에서도 고장만 걸러 내는 한계. 정밀도는 출력된 값으로 봅니다. */
const SLOW_MS = 80;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** beatSec 간격의 4/4 곡 */
function songMap(count: number, beatSec: number, mapVersion = 1, songId = 'song'): SongMap {
  return {
    type: 'SONG_MAP',
    songId,
    mapVersion,
    title: '시험 곡',
    durationSec: count * beatSec,
    bpm: 60 / beatSec,
    beats: Array.from({ length: count }, (_, i) => ({ timeSec: i * beatSec, position: (i % 4) + 1 })),
    meters: [{ timeSec: 0, numerator: 4, denominator: 4 }],
    sections: [],
  };
}

function songState(change: Partial<SongState>): SongState {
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
    beat: 1,
    ...change,
  };
}

function checkClock(): void {
  const clock = new HubClock();
  const real = 5000.25;
  let now = 1_000_000;
  const ask = (up: number, down: number, offset = real) => {
    const jump = clock.add(now, Math.floor(now + up + offset), now + up + down);
    now += 1000;
    return jump;
  };
  for (const [up, down] of [[25, 10], [12, 28], [2, 2], [30, 11], [10, 30]]) {
    assert.equal(ask(up, down), 0, '늦게 오간 답을 시계가 바뀐 것으로 보면 안 됩니다');
  }
  assert.ok(Math.abs(clock.offsetMs - real) <= 0.5, '가장 빨리 오간 답을 써야 합니다');
  for (let i = 0; i < 60; i++) assert.equal(ask(0.1, 0.1), 0, '1ms 아래를 버린 값은 시계 변경이 아닙니다');

  const jump = ask(2, 2, real - 12_000);
  assert.ok(Math.abs(jump + 12_000) < 2, `바뀐 만큼을 알려야 합니다: ${jump}`);
  assert.ok(Math.abs(clock.offsetMs - (real - 12_000)) < 2);
  console.log('verify-song-sync: 시계 맞추기 OK');
}

function checkMath(): void {
  const song = new SongFollower();
  song.map = songMap(64, 0.5);
  song.state = songState({ hubTimeMs: 1_000_000, positionSec: 10 });
  const fire = (leadBeats: number, delayMs: number) => song.fireMs(14, { leadBeats, delayMs }, 0);
  assert.deepEqual([fire(0, 0), fire(0, 80), fire(1, 0), fire(2, 0)], [1_004_000, 1_003_920, 1_003_500, 1_003_000]);

  // 10초부터 느려지는 곡: 2박 먼저는 앞 빠르기로 셉니다.
  song.map = { ...song.map, beats: [8, 9, 9.5, 10, 11, 12].map((timeSec) => ({ timeSec, position: 1 })) };
  song.state = songState({ hubTimeMs: 0, positionSec: 8 });
  assert.equal(song.fireMs(11, { leadBeats: 2, delayMs: 0 }, 0), 1500);

  // 반복하는 곳의 처음보다 먼저 할 일은 앞 바퀴의 끝에서 합니다.
  song.map = songMap(64, 0.5);
  song.state = songState({ hubTimeMs: 0, positionSec: 8, loop: { startSec: 8, endSec: 12 } });
  assert.equal(song.fireMs(8, { leadBeats: 1, delayMs: 0 }, 0), 3500);
  assert.equal(song.fireMs(8, ON_BEAT, 1), 4000);
  assert.equal(song.fireMs(12, ON_BEAT, 0), null, '반복 밖의 일은 하지 않습니다');
  assert.equal(song.positionAt(5000), 9);

  song.state = songState({ mapVersion: 2 });
  assert.equal(song.ready, false, '표와 판이 다르면 새 표를 기다려야 합니다');
  console.log('verify-song-sync: 계산 OK');
}

async function checkSchedule(): Promise<void> {
  // 기준점이 매번 몇 ms씩 달라져도 놓치거나 두 번 하지 않아야 합니다.
  const sync = new SongSync(localNow);
  const news: SongNews[] = [];
  sync.onNews = (item) => news.push(item);
  const map = songMap(200, 0.1);
  sync.receive(map);
  const started = localNow() + 30;
  const tell = (change: Partial<SongState>) => sync.receive(songState(change));
  const fires: SongFire[] = [];
  tell({ hubTimeMs: started });
  const stop = sync.schedule(map.beats.map((beat) => beat.timeSec), ON_BEAT, (fire) => fires.push(fire));
  for (let i = 0; i < 40; i++) {
    await wait(37);
    const at = localNow();
    tell({ hubTimeMs: at + (i % 2 ? 6 : -6), positionSec: Math.max(0, (at - started) / 1000) });
  }
  const seen = fires.map((fire) => Math.round(fire.targetSec * 10));
  assert.deepEqual(seen, seen.map((_, i) => i), `박마다 한 번씩: ${seen}`);
  assert.ok(seen.length >= 14, `${seen.length}박`);
  assert.equal(news.filter((item) => item === 'moved').length, 1, '이어지는 재생을 이동으로 보면 안 됩니다');

  tell({ playing: false, positionSec: 5 });
  const paused = fires.length;
  await wait(250);
  assert.equal(fires.length, paused, '멈추면 예약을 지워야 합니다');

  tell({ hubTimeMs: localNow(), positionSec: 12 });
  await wait(150);
  assert.equal(fires[paused].targetSec, 12, '건너뛴 박을 따라 하면 안 됩니다');

  const loop = { startSec: 3, endSec: 3.4 };
  const before = fires.length;
  tell({ hubTimeMs: localNow(), positionSec: 3, loop });
  await wait(1000);
  const looped = fires.slice(before).map((fire) => Math.round(fire.targetSec * 10));
  assert.deepEqual(looped.slice(0, 9), [30, 31, 32, 33, 30, 31, 32, 33, 30], `반복: ${looped}`);

  // 허브가 다시 켜져 시계가 12초 뒤로 가도 이어집니다.
  let skew = 0;
  const restarted = new SongSync(() => localNow() + skew);
  const beats: number[] = [];
  restarted.receive(map);
  restarted.receive(songState({ hubTimeMs: localNow() }));
  restarted.schedule(map.beats.map((beat) => beat.timeSec), ON_BEAT, (fire) => beats.push(Math.round(fire.targetSec * 10)));
  await wait(330);
  skew = -12_000;
  restarted.shift(skew);
  await wait(330);
  assert.deepEqual(beats, [0, 1, 2, 3, 4, 5, 6], '시계가 바뀌어도 박을 잇달아 세야 합니다');

  // 소식이 끊겨도 스스로 이어 갑니다.
  await wait(5900);
  assert.equal(restarted.lost, true);
  assert.ok(beats.length >= 63, `끊긴 뒤에도 이어 감: ${beats.length}`);
  stop();
  sync.clear();
  restarted.clear();
  console.log('verify-song-sync: 예약 OK');
}

/** 이전 SDK(1.1.0 b12까지)가 GO를 실행하던 방식 그대로 */
class OldDevice {
  offset = 0;
  goErrors: number[] = [];
  readonly songs: string[] = [];
  readonly socket: WebSocket;

  constructor(port: number, readonly part = 'LIGHTING', readonly id = `old-${part}`) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.socket.on('open', () => {
      this.send({ type: 'REGISTER', part, name: id });
      this.send({ type: 'TIME_SYNC_REQ', clientTimeMs: localNow() });
    });
    this.socket.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'TIME_SYNC_RES') {
        assert.ok(Number.isInteger(msg.hubTimeMs), '예전처럼 정수로 보내야 합니다');
        this.offset = msg.clockOffsetMs;
      }
      if (msg.type === 'SONG_MAP' || msg.type === 'SONG_STATE') this.songs.push(`${msg.type}:${msg.songId}`);
      if (msg.type === 'GO') {
        assert.ok(Number.isInteger(msg.executeAt));
        this.goErrors.push(msg.executeAt - this.offset - localNow());
        this.send({ type: 'ACK', refMsgId: msg.msgId, cueId: msg.cue.id, ok: true });
      }
    });
  }

  send(body: Record<string, unknown>): void {
    this.socket.send(JSON.stringify({ msgId: 'm', sentAt: localNow(), clientId: this.id, ...body }));
  }
}

async function checkHub(): Promise<void> {
  const probe = http.createServer();
  const port = await new Promise<number>((resolve) => {
    probe.listen(0, '127.0.0.1', () => resolve((probe.address() as AddressInfo).port));
  });
  await new Promise((r) => probe.close(r));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartq-song-'));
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
  const status = async () =>
    (await (await fetch(`http://127.0.0.1:${port}/api/status`)).json()) as HubStatus;
  const go = () => fetch(`http://127.0.0.1:${port}/api/go`, { method: 'POST' });
  const map = (songId: string) => ({ ...songMap(40, 0.1, 1, songId) });
  const state = (songId: string, change: Partial<SongState> = {}) => songState({ songId, ...change });
  const wallNow = Date.now;
  const sockets: WebSocket[] = [];
  const join = async (part: string, id?: string) => {
    const device = new OldDevice(port, part, id);
    sockets.push(device.socket);
    await wait(60);
    return device;
  };

  try {
    const light = await join('LIGHTING');
    const score = await join('SCORE', 'score-1');
    assert.equal((await status()).connectionLamps.AUDIO, 'gray', '스코어가 다른 파트의 표시등을 켜면 안 됩니다');

    light.send(map('가짜'));
    await wait(30);
    assert.deepEqual(light.songs, [], '스코어로 등록하지 않은 기기의 곡은 전달하지 않습니다');

    score.send(map('곡1'));
    score.send(state('곡1', { playing: false }));
    await wait(30);
    const first = ['SONG_MAP:곡1', 'SONG_STATE:곡1'];
    assert.deepEqual(light.songs, first);
    assert.deepEqual(score.songs, first, '보낸 스코어에도 돌아와야 합니다');
    assert.deepEqual((await join('VIDEO')).songs, first, '늦게 들어와도 표, 상태 순서로 받아야 합니다');

    // 스코어 두 대: 재생 중인 쪽을 노는 쪽이 끊지 못합니다.
    const spare = await join('SCORE', 'score-2');
    score.send(state('곡1'));
    spare.send(map('곡2'));
    spare.send(state('곡2'));
    await wait(30);
    assert.ok(!light.songs.some((song) => song.endsWith('곡2')));
    score.send(state('곡1', { playing: false }));
    spare.send(state('곡2'));
    await wait(30);
    assert.deepEqual(light.songs.slice(-2), ['SONG_MAP:곡2', 'SONG_STATE:곡2'], '넘겨받을 때도 표가 먼저입니다');
    spare.socket.close();
    score.socket.close();
    await wait(30);
    assert.deepEqual((await join('AUDIO')).songs, [], '스코어가 나가면 지난 곡을 알리지 않습니다');
    console.log('verify-song-sync: 허브 전달 OK');

    // 새 SDK가 허브의 시계에 맞춰 박마다 움직입니다.
    const player = await join('SCORE', 'score-3');
    const client = new ShowClient({
      hubHost: '127.0.0.1',
      port,
      role: 'LIGHTING',
      WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket,
    });
    client.connect();
    await wait(700);
    const late: number[] = [];
    client.song.schedule([0, 0.5, 1], ON_BEAT, (fire) => {
      late.push(client.hubNow() - (begin + fire.targetSec * 1000));
    });
    const begin = client.hubNow() + 60;
    player.send(map('곡3'));
    player.send(state('곡3', { hubTimeMs: begin }));
    await wait(1200);
    assert.equal(late.length, 3);
    assert.ok(Math.max(...late.map(Math.abs)) < SLOW_MS, `박 오차 ${late.map((ms) => ms.toFixed(1))}ms`);
    console.log(`verify-song-sync: SDK 박 오차 ${late.map((ms) => ms.toFixed(1)).join(', ')}ms`);

    // 허브 컴퓨터의 시계를 1시간 앞으로 고쳐도 GO와 화면이 그대로여야 합니다.
    Date.now = () => wallNow() + 3_600_000;
    light.goErrors.length = 0;
    const errors: number[] = [];
    client.onGo = (_cue, meta) => errors.push(meta.errorMs);
    light.send({ type: 'HEARTBEAT' });
    client.disconnect();
    client.connect();
    await wait(300);
    assert.equal((await go()).status, 200);
    await wait(300);
    const after = await status();
    assert.ok(Math.abs(light.goErrors[0] - 200) < SLOW_MS, `이전 SDK의 GO까지 남은 시간 ${light.goErrors[0]}ms`);
    assert.ok(errors.length === 1 && Math.abs(errors[0]) < SLOW_MS, `새 SDK GO 오차 ${errors}`);
    assert.ok(Math.abs(after.currentCueStartedAt! - Date.now()) < 1000, '남은 시간은 컴퓨터 시계로 셉니다');
    assert.ok(Math.abs(after.lastGoAt! - Date.now()) < 1000);
    client.disconnect();
    console.log('verify-song-sync: 컴퓨터 시계를 고쳐도 GO 그대로 OK');
  } finally {
    Date.now = wallNow;
    for (const socket of sockets) socket.terminate();
    await hub.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  checkClock();
  checkMath();
  await checkSchedule();
  await checkHub();
  console.log('verify-song-sync: OK');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
