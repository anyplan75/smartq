/**
 * WebSocket 클라이언트 등록·하트비트·시계동기 관리
 */

import type { WebSocket } from 'ws';
import {
  HEARTBEAT_TIMEOUT_MS,
  createMsgId,
  type ProtocolMessage,
  type RegisterMessage,
  type SongMapMessage,
  type SongStateMessage,
  type TimeSyncReqMessage,
} from '../shared/protocol.js';
import type { CuePart, RegisteredClient } from '../shared/types.js';
import { hubNow } from './hub-clock.js';

interface LiveClient {
  info: RegisteredClient;
  socket: WebSocket;
}

interface SongFeed {
  map?: SongMapMessage;
  state?: SongStateMessage;
}

export class ClientRegistry {
  private readonly byId = new Map<string, LiveClient>();
  /** 스코어마다 마지막으로 보낸 곡 소식 */
  private readonly songs = new Map<WebSocket, SongFeed>();
  /** 지금 다른 기기에 전달하는 스코어 */
  private leader: WebSocket | null = null;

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
    const now = Date.now();
    const hubTimeMs = hubNow();
    const clockOffsetMs = hubTimeMs - msg.clientTimeMs;
    const live = this.byId.get(msg.clientId);
    if (live) {
      live.info.clockOffsetMs = clockOffsetMs;
      live.info.lastHeartbeatAt = now;
      live.info.state = 'ONLINE';
    }
    return {
      type: 'TIME_SYNC_RES',
      msgId: createMsgId('ts'),
      sentAt: now,
      clientId: msg.clientId,
      hubTimeMs,
      clientTimeMs: msg.clientTimeMs,
      clockOffsetMs,
    };
  }

  /**
   * 스코어의 곡 소식을 보낸 쪽까지 모두에게 전달합니다. 스코어는 돌아온 소식으로 전달되는지 압니다.
   * 스코어가 여럿이면 재생 중인 한 대만 전달하고, 그 곡이 멈춘 뒤 다른 스코어가 재생하면 넘겨줍니다.
   */
  relaySong(socket: WebSocket, msg: SongMapMessage | SongStateMessage): void {
    if (this.findBySocket(socket)?.info.part !== 'SCORE') return;
    const feed = this.songs.get(socket) ?? {};
    this.songs.set(socket, feed);
    if (msg.type === 'SONG_MAP') feed.map = msg;
    else feed.state = msg;

    if (this.leader === socket) {
      this.broadcast(msg);
      return;
    }
    const leading = this.leader && this.findBySocket(this.leader);
    if (leading && leading.info.state === 'ONLINE') {
      if (this.songs.get(leading.socket)?.state?.playing || !feed.state?.playing) return;
    }
    this.leader = socket;
    for (const part of songParts(feed)) this.broadcast(part);
  }

  /** 늦게 들어온 기기에 지금 곡을 알립니다. */
  sendSong(socket: WebSocket): void {
    const feed = this.leader && this.songs.get(this.leader);
    if (feed) for (const part of songParts(feed)) socket.send(JSON.stringify(part));
  }

  removeSocket(socket: WebSocket): void {
    this.songs.delete(socket);
    if (this.leader === socket) this.leader = null;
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

/** 표가 있어야 상태를 계산할 수 있으므로 표를 먼저 보냅니다. */
function songParts({ map, state }: SongFeed): ProtocolMessage[] {
  return [map, state].filter((part) => part !== undefined);
}
