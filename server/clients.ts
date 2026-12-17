/**
 * WebSocket 클라이언트 등록·하트비트·시계동기 관리
 */

import type { WebSocket } from 'ws';
import {
  HEARTBEAT_TIMEOUT_MS,
  createMsgId,
  type ProtocolMessage,
  type RegisterMessage,
  type TimeSyncReqMessage,
} from '../shared/protocol.js';
import type { CuePart, RegisteredClient } from '../shared/types.js';

interface LiveClient {
  info: RegisteredClient;
  socket: WebSocket;
}

export class ClientRegistry {
  private readonly byId = new Map<string, LiveClient>();

  register(socket: WebSocket, msg: RegisterMessage): RegisteredClient {
    const now = Date.now();
    const info: RegisteredClient = {
      clientId: msg.clientId,
      part: msg.part,
      name: msg.name,
      state: 'ONLINE',
      lastHeartbeatAt: now,
      clockOffsetMs: 0,
      connectedAt: now,
    };
    // 같은 ID 재접속 시 이전 소켓 교체
    const prev = this.byId.get(msg.clientId);
    if (prev && prev.socket !== socket) {
      try {
        prev.socket.close();
      } catch {
        /* ignore */
      }
    }
    this.byId.set(msg.clientId, { info, socket });
    return info;
  }

  findBySocket(socket: WebSocket): LiveClient | undefined {
    for (const live of this.byId.values()) {
      if (live.socket === socket) return live;
    }
    return undefined;
  }

  heartbeat(clientId: string): void {
    const live = this.byId.get(clientId);
    if (!live) return;
    live.info.lastHeartbeatAt = Date.now();
    live.info.state = 'ONLINE';
  }

  handleTimeSync(msg: TimeSyncReqMessage): ProtocolMessage {
    const hubTimeMs = Date.now();
    const clockOffsetMs = hubTimeMs - msg.clientTimeMs;
    const live = this.byId.get(msg.clientId);
    if (live) {
      live.info.clockOffsetMs = clockOffsetMs;
      live.info.lastHeartbeatAt = hubTimeMs;
      live.info.state = 'ONLINE';
    }
    return {
      type: 'TIME_SYNC_RES',
      msgId: createMsgId('ts'),
      sentAt: hubTimeMs,
      clientId: msg.clientId,
      hubTimeMs,
      clientTimeMs: msg.clientTimeMs,
      clockOffsetMs,
    };
  }

  removeSocket(socket: WebSocket): void {
    const live = this.findBySocket(socket);
    if (!live) return;
    live.info.state = 'OFFLINE';
    this.byId.delete(live.info.clientId);
  }

  /** 6초 미응답 → OFFLINE */
  sweepHeartbeats(): string[] {
    const now = Date.now();
    const offlined: string[] = [];
    for (const live of this.byId.values()) {
      if (now - live.info.lastHeartbeatAt > HEARTBEAT_TIMEOUT_MS) {
        if (live.info.state !== 'OFFLINE') {
          live.info.state = 'OFFLINE';
          offlined.push(live.info.clientId);
        }
      }
    }
    return offlined;
  }

  list(): RegisteredClient[] {
    return [...this.byId.values()].map((l) => ({ ...l.info }));
  }

  /** 파트에 맞는 클라이언트에게 메시지 전송 */
  broadcast(msg: ProtocolMessage, partFilter?: CuePart | 'ALL'): number {
    const raw = JSON.stringify(msg);
    let sent = 0;
    for (const live of this.byId.values()) {
      if (live.info.state === 'OFFLINE') continue;
      if (
        partFilter &&
        partFilter !== 'ALL' &&
        live.info.part !== 'ALL' &&
        live.info.part !== partFilter
      ) {
        continue;
      }
      if (live.socket.readyState === live.socket.OPEN) {
        live.socket.send(raw);
        sent += 1;
      }
    }
    return sent;
  }

  sendTo(clientId: string, msg: ProtocolMessage): boolean {
    const live = this.byId.get(clientId);
    if (!live || live.socket.readyState !== live.socket.OPEN) return false;
    live.socket.send(JSON.stringify(msg));
    return true;
  }

  get(clientId: string): RegisteredClient | undefined {
    return this.byId.get(clientId)?.info;
  }
}
