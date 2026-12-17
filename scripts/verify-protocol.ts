/**
 * 프로토콜·타입·직렬화 단위 검증 (서버 기동 없이)
 */

import assert from 'node:assert/strict';
import {
  ACK_TIMEOUT_MS,
  GO_LEAD_MS,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  STANDBY_LEAD_SECONDS,
  createMsgId,
  parseProtocolMessage,
  serializeMessage,
  type GoMessage,
} from '../shared/protocol.js';
import {
  DEFAULT_SAFE_STATE,
  type Cue,
  type CueSheet,
} from '../shared/types.js';

function main(): void {
  assert.equal(HEARTBEAT_INTERVAL_MS, 2000);
  assert.equal(HEARTBEAT_TIMEOUT_MS, 6000);
  assert.equal(GO_LEAD_MS, 200);
  assert.equal(ACK_TIMEOUT_MS, 500);
  assert.deepEqual([...STANDBY_LEAD_SECONDS], [30, 10]);

  const cue: Cue = {
    id: 'cue_test',
    order: 1,
    scheduledAt: null,
    durationSec: 2,
    part: 'LIGHTING',
    kind: 'SINGLE',
    preWaitSec: 0,
    autoFollow: false,
    fadeSec: 1,
    payload: { a: 1 },
    memo: '테스트',
  };

  const go: GoMessage = {
    type: 'GO',
    msgId: createMsgId('go'),
    sentAt: Date.now(),
    cue,
    executeAt: Date.now() + GO_LEAD_MS,
    hubTimeMs: Date.now(),
  };

  const raw = serializeMessage(go);
  const parsed = parseProtocolMessage(raw);
  assert.equal(parsed.type, 'GO');
  assert.ok(DEFAULT_SAFE_STATE.lighting.blackout);

  const sheet: CueSheet = {
    version: 1,
    updatedAt: new Date().toISOString(),
    title: 'verify',
    cues: [cue],
    currentCueId: cue.id,
  };
  assert.equal(sheet.cues[0].kind, 'SINGLE');

  console.log('verify-protocol: OK');
}

main();
