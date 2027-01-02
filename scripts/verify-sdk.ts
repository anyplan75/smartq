/**
 * ShowClient SDK 스모크: 4파트 연결 → GO → ACK → 오차 로그
 */

import WebSocket from 'ws';
import { ShowClient, type ShowClientRole } from '../sdk/show-client.js';

const HOST = process.env.SMARTQ_HOST || '127.0.0.1';
const PORT = Number(process.env.SMARTQ_PORT || 43600);
const ROLES: ShowClientRole[] = ['LIGHTING', 'INTERCOM', 'AUDIO', 'VIDEO'];

async function wait(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

async function main(): Promise<void> {
  const connected = new Set<string>();
  const goHits = new Map<string, number>();
  const clients = ROLES.map((role) => {
    const c = new ShowClient({
      hubHost: HOST,
      port: PORT,
      role,
      name: `verify-${role}`,
      WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket,
    });
    c.onConnectionChange = (ok) => {
      if (ok) connected.add(role);
      else connected.delete(role);
    };
    c.onGo = (_cue, meta) => {
      goHits.set(role, meta.errorMs);
      console.log(`[verify] ${role} GO 오차=${meta.errorMs.toFixed(1)}ms`);
    };
    c.connect();
    return c;
  });

  for (let i = 0; i < 40; i++) {
    if (connected.size === 4) break;
    await wait(250);
  }
  if (connected.size !== 4) {
    throw new Error(`연결 실패: ${connected.size}/4`);
  }
  console.log('verify-sdk: 4파트 연결 OK');

  // TIME_SYNC 여유
  await wait(500);

  const sendGo = () =>
    fetch(`http://${HOST}:${PORT}/api/go`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  let goRes = await sendGo();
  if (goRes.status === 409) {
    // 앞 검증의 GO 때문에 아직 잠겨 있으면 풀린 뒤 한 번만 다시 보냅니다.
    const { lockRemainMs = 0 } = (await goRes.json()) as { lockRemainMs?: number };
    await wait(lockRemainMs + 50);
    goRes = await sendGo();
  }
  if (!goRes.ok) throw new Error(`GO 실패: ${goRes.status}`);
  await wait(800);

  // LIGHTING 큐가 첫 데모 큐면 LIGHTING만 GO 히트. ALL이면 전원.
  // 최소 1개 이상 히트면 성공으로 본다.
  if (goHits.size < 1) {
    throw new Error('GO 콜백이 호출되지 않았습니다');
  }

  const panicRes = await fetch(`http://${HOST}:${PORT}/api/panic`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'verify-sdk' }),
  });
  if (!panicRes.ok) throw new Error('PANIC 실패');
  await wait(300);

  for (const c of clients) c.disconnect();
  console.log('verify-sdk: OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
