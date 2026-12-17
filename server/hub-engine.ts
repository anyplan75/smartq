/**
 * 쇼 컨트롤 엔진: GO / PREV / GOTO / PANIC / STANDBY / ACK 감시
 */

import {
  ACK_TIMEOUT_MS,
  GO_LEAD_MS,
  STANDBY_LEAD_SECONDS,
  createMsgId,
  type AckMessage,
  type ProtocolMessage,
} from '../shared/protocol.js';
import {
  DEFAULT_SAFE_STATE,
  type Cue,
  type HubStatus,
} from '../shared/types.js';
import { ClientRegistry } from './clients.js';
import { CueSheetStore } from './cuesheet-store.js';

interface PendingAck {
  cueId: string;
  clientId: string;
  refMsgId: string;
  sentAt: number;
  timedOut: boolean;
}

export class HubEngine {
  private lastGoAt: number | null = null;
  private lastPanicAt: number | null = null;
  private readonly warnings: string[] = [];
  private readonly pendingAcks: PendingAck[] = [];
  /** scheduledAt 기반 STANDBY 중복 방지 키 = cueId:secondsBefore */
  private readonly standbySent = new Set<string>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private standbyTimer: NodeJS.Timeout | null = null;
  private ackTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly clients: ClientRegistry,
    private readonly store: CueSheetStore,
    private readonly port: number,
  ) {}

  start(): void {
    this.heartbeatTimer = setInterval(() => {
      const offlined = this.clients.sweepHeartbeats();
      for (const id of offlined) {
        this.pushWarning(`클라이언트 OFFLINE: ${id} (하트비트 6초 미응답)`);
      }
    }, 1000);

    this.standbyTimer = setInterval(() => this.checkStandby(), 500);
    this.ackTimer = setInterval(() => this.checkAckTimeouts(), 100);
  }

  stop(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.standbyTimer) clearInterval(this.standbyTimer);
    if (this.ackTimer) clearInterval(this.ackTimer);
  }

  status(): HubStatus {
    return {
      hubTimeMs: Date.now(),
      port: this.port,
      cueSheet: this.store.get(),
      clients: this.clients.list(),
      lastGoAt: this.lastGoAt,
      lastPanicAt: this.lastPanicAt,
      pendingAcks: this.pendingAcks.map((p) => ({
        cueId: p.cueId,
        clientId: p.clientId,
        sentAt: p.sentAt,
        timedOut: p.timedOut,
      })),
      warnings: [...this.warnings].slice(-50),
    };
  }

  handleAck(msg: AckMessage): void {
    const pending = this.pendingAcks.find(
      (p) => p.refMsgId === msg.refMsgId && p.clientId === msg.clientId,
    );
    if (pending) {
      const idx = this.pendingAcks.indexOf(pending);
      this.pendingAcks.splice(idx, 1);
    }
  }

  /** 현재 큐 GO → 성공 시 다음(autoFollow 또는 커서 유지 후 수동) */
  go(cueId?: string): { ok: boolean; cue: Cue | null; executeAt: number; msgId: string; warning?: string } {
    const sheet = this.store.get();
    const targetId = cueId ?? sheet.currentCueId;
    if (!targetId) {
      return { ok: false, cue: null, executeAt: 0, msgId: '', warning: '현재 큐가 없습니다' };
    }
    const cue = sheet.cues.find((c) => c.id === targetId) ?? null;
    if (!cue) {
      return { ok: false, cue: null, executeAt: 0, msgId: '', warning: `큐 없음: ${targetId}` };
    }

    const hubTimeMs = Date.now();
    const executeAt = hubTimeMs + GO_LEAD_MS;
    const msgId = createMsgId('go');
    const goMsg: ProtocolMessage = {
      type: 'GO',
      msgId,
      sentAt: hubTimeMs,
      cue,
      executeAt,
      hubTimeMs,
    };

    const targets = this.resolveTargets(cue);
    for (const client of targets) {
      this.clients.sendTo(client.clientId, goMsg);
      this.pendingAcks.push({
        cueId: cue.id,
        clientId: client.clientId,
        refMsgId: msgId,
        sentAt: hubTimeMs,
        timedOut: false,
      });
    }

    // GROUP_SYNC: 자식도 같은 executeAt으로 전송
    if (cue.kind === 'GROUP_SYNC' && cue.childIds?.length) {
      for (const childId of cue.childIds) {
        const child = sheet.cues.find((c) => c.id === childId);
        if (!child) continue;
        const childMsgId = createMsgId('go');
        const childMsg: ProtocolMessage = {
          type: 'GO',
          msgId: childMsgId,
          sentAt: hubTimeMs,
          cue: child,
          executeAt,
          hubTimeMs,
        };
        for (const client of this.resolveTargets(child)) {
          this.clients.sendTo(client.clientId, childMsg);
          this.pendingAcks.push({
            cueId: child.id,
            clientId: client.clientId,
            refMsgId: childMsgId,
            sentAt: hubTimeMs,
            timedOut: false,
          });
        }
      }
    }

    // GROUP_SEQ: 첫 자식만 즉시, 나머지는 엔진 확장 지점에서 처리(1단계는 순차 커서 이동)
    if (cue.kind === 'GROUP_SEQ' && cue.childIds?.length) {
      const firstChild = sheet.cues.find((c) => c.id === cue.childIds![0]);
      if (firstChild) {
        const childMsgId = createMsgId('go');
        const childMsg: ProtocolMessage = {
          type: 'GO',
          msgId: childMsgId,
          sentAt: hubTimeMs,
          cue: firstChild,
          executeAt,
          hubTimeMs,
        };
        for (const client of this.resolveTargets(firstChild)) {
          this.clients.sendTo(client.clientId, childMsg);
          this.pendingAcks.push({
            cueId: firstChild.id,
            clientId: client.clientId,
            refMsgId: childMsgId,
            sentAt: hubTimeMs,
            timedOut: false,
          });
        }
      }
    }

    this.lastGoAt = hubTimeMs;

    // 커서 전진: autoFollow면 다음 최상위 큐로
    if (cue.autoFollow) {
      this.store.setCurrent(cue.id);
      this.store.moveRelative(1);
    } else {
      this.store.setCurrent(cue.id);
    }

    return { ok: true, cue, executeAt, msgId };
  }

  prev(): { ok: boolean; currentCueId: string | null } {
    const sheet = this.store.moveRelative(-1);
    return { ok: true, currentCueId: sheet.currentCueId };
  }

  goto(cueId: string): { ok: boolean; currentCueId: string | null } {
    const sheet = this.store.setCurrent(cueId);
    return { ok: true, currentCueId: sheet.currentCueId };
  }

  panic(reason = 'operator'): { ok: boolean; msgId: string } {
    const hubTimeMs = Date.now();
    const panicMsgId = createMsgId('panic');
    const panicMsg: ProtocolMessage = {
      type: 'PANIC',
      msgId: panicMsgId,
      sentAt: hubTimeMs,
      hubTimeMs,
      reason,
    };
    this.clients.broadcast(panicMsg, 'ALL');

    const safeMsg: ProtocolMessage = {
      type: 'DEFAULT_SAFE_STATE',
      msgId: createMsgId('safe'),
      sentAt: hubTimeMs,
      state: DEFAULT_SAFE_STATE,
      hubTimeMs,
    };
    this.clients.broadcast(safeMsg, 'ALL');

    for (const client of this.clients.list()) {
      if (client.state === 'OFFLINE') continue;
      this.pendingAcks.push({
        cueId: '__panic__',
        clientId: client.clientId,
        refMsgId: panicMsgId,
        sentAt: hubTimeMs,
        timedOut: false,
      });
    }

    this.lastPanicAt = hubTimeMs;
    this.pushWarning(`PANIC 발동: ${reason}`);
    return { ok: true, msgId: panicMsgId };
  }

  private resolveTargets(cue: Cue) {
    const all = this.clients.list().filter((c) => c.state !== 'OFFLINE');
    if (cue.part === 'ALL') return all;
    return all.filter((c) => c.part === cue.part || c.part === 'ALL');
  }

  private checkStandby(): void {
    const now = Date.now();
    const sheet = this.store.get();
    for (const cue of sheet.cues) {
      if (!cue.scheduledAt) continue;
      const at = Date.parse(cue.scheduledAt);
      if (Number.isNaN(at)) continue;
      const remainSec = (at - now) / 1000;
      for (const lead of STANDBY_LEAD_SECONDS) {
        const key = `${cue.id}:${lead}`;
        if (this.standbySent.has(key)) continue;
        // lead 초 전 ±0.6초 창에서 한 번만 전송
        if (remainSec <= lead && remainSec > lead - 0.6) {
          const hubTimeMs = Date.now();
          const msg: ProtocolMessage = {
            type: 'STANDBY',
            msgId: createMsgId('stb'),
            sentAt: hubTimeMs,
            cue,
            secondsBefore: lead,
            hubTimeMs,
          };
          this.clients.broadcast(msg, cue.part);
          this.standbySent.add(key);
        }
      }
    }
  }

  private checkAckTimeouts(): void {
    const now = Date.now();
    for (const p of this.pendingAcks) {
      if (p.timedOut) continue;
      if (now - p.sentAt >= ACK_TIMEOUT_MS) {
        p.timedOut = true;
        this.pushWarning(
          `ACK 미수신 경고(${ACK_TIMEOUT_MS}ms): client=${p.clientId} cue=${p.cueId}`,
        );
      }
    }
  }

  private pushWarning(text: string): void {
    const line = `[${new Date().toISOString()}] ${text}`;
    this.warnings.push(line);
    if (this.warnings.length > 200) this.warnings.shift();
    console.warn(line);
  }
}
