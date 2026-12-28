/**
 * SmartQ 공통 통신 모듈 (TypeScript)
 *
 * 사용 예:
 *   const client = new ShowClient({ hubHost: '192.168.0.10', role: 'LIGHTING' });
 *   client.onGo = (cue, meta) => { ... };
 *   client.connect();
 *
 * 개발자는 onStandby / onGo / onPanic / onRestoreState 만 구현하면 됩니다.
 * REGISTER·HEARTBEAT(2초)·TIME_SYNC·재연결·ACK(GO/PANIC 500ms 내)는 자동입니다.
 *
 * 스마트 스코어의 박에 맞추려면 client.song을 씁니다(sdk/README.md).
 */

import {
  ACK_TIMEOUT_MS,
  HEARTBEAT_INTERVAL_MS,
  createMsgId,
  parseProtocolMessage,
  type ProtocolMessage,
  type GoMessage,
  type PanicMessage,
  type RestoreStateMessage,
  type StandbyMessage,
} from '../shared/protocol.js';
import type { Cue, CuePart, RestoreStateSnapshot } from '../shared/types.js';
import { HubClock, SongSync, localNow } from './song-sync.js';

export * from './song-sync.js';

export type ShowClientRole = Extract<
  CuePart,
  'LIGHTING' | 'INTERCOM' | 'AUDIO' | 'VIDEO'
>;

export interface ShowClientOptions {
  /** 허브 IP 또는 호스트명 (포트 생략 시 8080) */
  hubHost: string;
  /** 파트 역할 */
  role: ShowClientRole;
  /** 기본 8080 */
  port?: number;
  /** 표시 이름 (기본: role) */
  name?: string;
  /** 고정 클라이언트 ID (없으면 자동 생성) */
  clientId?: string;
  /** ws / wss (기본 ws) */
  secure?: boolean;
  /** Node 환경에서 주입할 WebSocket 구현 (미지정 시 전역 WebSocket) */
  WebSocketImpl?: typeof WebSocket;
}

export interface GoMeta {
  /** 허브 executeAt (epoch ms) */
  executeAt: number;
  /** 로컬 보정 시각 = executeAt - clockOffset */
  localExecuteAt: number;
  /** 실제 onGo 호출 시각 (로컬) */
  firedAt: number;
  /** 실행 오차(ms) = firedAt - localExecuteAt (0.01초=10ms 단위로 표시 권장) */
  errorMs: number;
  msgId: string;
}

type TimerHandle = ReturnType<typeof setTimeout>;

/** 연결되자마자 시계를 맞추려고 빠르게 여러 번 묻고, 그 뒤로는 1초마다 묻습니다. */
const FIRST_SYNCS = 8;
const FIRST_SYNC_MS = 60;
const SYNC_MS = 1000;

function makeId(role: string): string {
  return `${role.toLowerCase()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 브라우저·Node 공용 ShowClient
 */
export class ShowClient {
  readonly clientId: string;
  readonly role: ShowClientRole;
  readonly name: string;

  /** 허브 시각 ≈ 로컬 + clockOffsetMs */
  clockOffsetMs = 0;
  /** 스마트 스코어의 곡 위치와 박, 예약 */
  readonly song = new SongSync(() => this.hubNow());
  connected = false;

  onStandby: ((cue: Cue, secondsBefore: number) => void) | null = null;
  onGo: ((cue: Cue, meta: GoMeta) => void) | null = null;
  onPanic: ((reason: string | undefined) => void) | null = null;
  onRestoreState: ((state: RestoreStateSnapshot, targetCueId: string) => void) | null =
    null;
  onConnectionChange: ((connected: boolean) => void) | null = null;
  onLog: ((line: string) => void) | null = null;

  private readonly hubHost: string;
  private readonly port: number;
  private readonly secure: boolean;
  private readonly WS: typeof WebSocket;
  private socket: WebSocket | null = null;
  private heartbeatTimer: TimerHandle | null = null;
  private reconnectTimer: TimerHandle | null = null;
  private goTimers = new Map<string, TimerHandle>();
  private intentionallyClosed = false;
  private readonly clock = new HubClock();
  private syncTimer: TimerHandle | null = null;

  constructor(opts: ShowClientOptions) {
    this.hubHost = opts.hubHost;
    this.port = opts.port ?? 8080;
    this.role = opts.role;
    this.name = opts.name ?? opts.role;
    this.clientId = opts.clientId ?? makeId(opts.role);
    this.secure = opts.secure ?? false;
    this.WS =
      opts.WebSocketImpl ??
      (typeof WebSocket !== 'undefined'
        ? WebSocket
        : (undefined as unknown as typeof WebSocket));
    if (!this.WS) {
      throw new Error(
        'WebSocket을 찾을 수 없습니다. Node에서는 ws 패키지를 WebSocketImpl로 넘기세요.',
      );
    }
  }

  get wsUrl(): string {
    const scheme = this.secure ? 'wss' : 'ws';
    return `${scheme}://${this.hubHost}:${this.port}/ws`;
  }

  /** 허브 시각 추정 */
  hubNow(): number {
    return localNow() + this.clockOffsetMs;
  }

  connect(): void {
    this.intentionallyClosed = false;
    this.clearReconnect();
    if (
      this.socket &&
      (this.socket.readyState === this.WS.OPEN ||
        this.socket.readyState === this.WS.CONNECTING)
    ) {
      return;
    }

    this.log(`연결 시도 ${this.wsUrl}`);
    const socket = new this.WS(this.wsUrl);
    this.socket = socket;

    // 브라우저 WebSocket · Node ws 모두 on* 콜백 지원
    socket.onopen = () => {
      this.connected = true;
      this.onConnectionChange?.(true);
      this.log('연결됨 → REGISTER');
      this.send({
        type: 'REGISTER',
        msgId: createMsgId('reg'),
        sentAt: localNow(),
        clientId: this.clientId,
        part: this.role,
        name: this.name,
      });
      this.startTimeSync();
      this.startHeartbeat();
    };

    socket.onmessage = (ev: MessageEvent | { data: unknown }) => {
      const data = ev.data;
      let raw: string;
      if (typeof data === 'string') raw = data;
      else if (typeof ArrayBuffer !== 'undefined' && data instanceof ArrayBuffer) {
        raw = new TextDecoder().decode(data);
      } else if (
        data &&
        typeof data === 'object' &&
        typeof (data as { toString?: (enc?: string) => string }).toString ===
          'function'
      ) {
        // Node ws Buffer 등
        raw = (data as { toString: (enc?: string) => string }).toString('utf8');
      } else {
        raw = String(data);
      }
      this.handleMessage(raw);
    };

    socket.onclose = () => {
      this.connected = false;
      this.onConnectionChange?.(false);
      this.stopHeartbeat();
      this.stopTimeSync();
      this.log('연결 종료');
      if (!this.intentionallyClosed) this.scheduleReconnect();
    };

    socket.onerror = () => {
      this.log('소켓 오류');
    };
  }

  disconnect(): void {
    this.intentionallyClosed = true;
    this.clearReconnect();
    this.stopHeartbeat();
    this.stopTimeSync();
    this.clearGoTimers();
    this.song.clear();
    try {
      this.socket?.close();
    } catch {
      /* ignore */
    }
    this.socket = null;
    this.connected = false;
    this.onConnectionChange?.(false);
  }

  private scheduleReconnect(): void {
    this.clearReconnect();
    this.reconnectTimer = setTimeout(() => {
      this.log('1초 후 재연결…');
      this.connect();
    }, 1000);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.send({
        type: 'HEARTBEAT',
        msgId: createMsgId('hb'),
        sentAt: localNow(),
        clientId: this.clientId,
      });
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private startTimeSync(count = 1): void {
    this.stopTimeSync();
    const sentAt = localNow();
    this.send({
      type: 'TIME_SYNC_REQ',
      msgId: createMsgId('ts'),
      sentAt,
      clientId: this.clientId,
      clientTimeMs: sentAt,
    });
    this.syncTimer = setTimeout(
      () => this.startTimeSync(count + 1),
      count < FIRST_SYNCS ? FIRST_SYNC_MS : SYNC_MS,
    );
  }

  private stopTimeSync(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private learnTime(sentMs: number, hubMs: number): void {
    const before = this.clockOffsetMs;
    const jump = this.clock.add(sentMs, hubMs, localNow());
    this.clockOffsetMs = this.clock.offsetMs;
    if (jump) this.song.shift(jump);
    if (Math.abs(this.clockOffsetMs - before) >= 1) {
      this.log(`TIME_SYNC offset=${this.clockOffsetMs.toFixed(1)}ms`);
    }
  }

  private handleMessage(raw: string): void {
    let msg: ProtocolMessage;
    try {
      msg = parseProtocolMessage(raw);
    } catch (err) {
      this.log(`메시지 파싱 실패: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    switch (msg.type) {
      case 'TIME_SYNC_RES':
        this.learnTime(msg.clientTimeMs, msg.hubTimeMs);
        break;
      case 'SONG_MAP':
      case 'SONG_STATE':
        this.song.receive(msg);
        break;
      case 'STANDBY':
        this.onStandby?.(msg.cue, msg.secondsBefore);
        this.log(`STANDBY ${msg.secondsBefore}s ${msg.cue.id}`);
        break;
      case 'GO':
        this.handleGo(msg);
        break;
      case 'PANIC':
        this.handlePanic(msg);
        break;
      case 'RESTORE_STATE':
        this.handleRestore(msg);
        break;
      case 'DEFAULT_SAFE_STATE':
        this.log('DEFAULT_SAFE_STATE 수신');
        break;
      case 'ERROR':
        this.log(`ERROR ${msg.code}: ${msg.message}`);
        break;
      default:
        break;
    }
  }

  private handleGo(msg: GoMessage): void {
    // 파트 필터: ALL 큐이거나 내 role과 같으면 처리
    if (msg.cue.part !== 'ALL' && msg.cue.part !== this.role) {
      return;
    }

    // 500ms 내 ACK 자동
    this.sendAck(msg.msgId, msg.cue.id, true);

    const localExecuteAt = msg.executeAt - this.clockOffsetMs;
    const delay = Math.max(0, localExecuteAt - localNow());
    const prev = this.goTimers.get(msg.msgId);
    if (prev) clearTimeout(prev);

    const timer = setTimeout(() => {
      this.goTimers.delete(msg.msgId);
      const firedAt = localNow();
      const errorMs = firedAt - localExecuteAt;
      this.onGo?.(msg.cue, {
        executeAt: msg.executeAt,
        localExecuteAt,
        firedAt,
        errorMs,
        msgId: msg.msgId,
      });
      this.log(
        `GO 실행 ${msg.cue.id} 오차=${(errorMs / 1000).toFixed(2)}s (${errorMs.toFixed(0)}ms)`,
      );
    }, delay);
    this.goTimers.set(msg.msgId, timer);
    this.log(`GO 예약 ${msg.cue.id} ${delay.toFixed(0)}ms 후`);
  }

  private handlePanic(msg: PanicMessage): void {
    this.sendAck(msg.msgId, '__panic__', true);
    this.clearGoTimers();
    this.onPanic?.(msg.reason);
    this.log(`PANIC ${msg.reason ?? ''}`);
  }

  private handleRestore(msg: RestoreStateMessage): void {
    this.onRestoreState?.(msg.state, msg.targetCueId);
    this.log(`RESTORE_STATE → ${msg.targetCueId}`);
  }

  private sendAck(refMsgId: string, cueId: string, ok: boolean): void {
    // ACK는 수신 즉시 (500ms 제한은 허브 측 감시)
    this.send({
      type: 'ACK',
      msgId: createMsgId('ack'),
      sentAt: localNow(),
      clientId: this.clientId,
      refMsgId,
      cueId,
      ok,
    });
    void ACK_TIMEOUT_MS; // 규격 상수 참조(문서화)
  }

  private send(msg: ProtocolMessage): void {
    if (!this.socket || this.socket.readyState !== this.WS.OPEN) return;
    this.socket.send(JSON.stringify(msg));
  }

  private clearGoTimers(): void {
    for (const t of this.goTimers.values()) clearTimeout(t);
    this.goTimers.clear();
  }

  private log(line: string): void {
    const text = `[${this.role}] ${line}`;
    this.onLog?.(text);
  }
}

export default ShowClient;
