/**
 * SmartQ WebSocket 통신 규격
 * 모든 메시지는 JSON 한 줄(객체)입니다. 인터넷 없이 로컬망에서만 사용합니다.
 */

import type {
  Cue,
  CuePart,
  DefaultSafeState,
  RestoreStateSnapshot,
} from './types.js';
import { DEFAULT_SAFE_STATE } from './types.js';

/** 하트비트 주기: 클라이언트가 2초마다 보냄 */
export const HEARTBEAT_INTERVAL_MS = 2000;
/** 하트비트 미응답 판정: 6초 동안 없으면 OFFLINE */
export const HEARTBEAT_TIMEOUT_MS = 6000;
/** GO 실행 시각 = 허브 시각 + 200ms (네트워크 지연 흡수) */
export const GO_LEAD_MS = 200;
/** ACK 미수신 경고 임계값 */
export const ACK_TIMEOUT_MS = 500;
/** STANDBY를 보내는 시점(초 전) */
export const STANDBY_LEAD_SECONDS = [30, 10] as const;

export type MessageType =
  | 'REGISTER'
  | 'HEARTBEAT'
  | 'TIME_SYNC_REQ'
  | 'TIME_SYNC_RES'
  | 'STANDBY'
  | 'GO'
  | 'ACK'
  | 'PANIC'
  | 'DEFAULT_SAFE_STATE'
  | 'RESTORE_STATE'
  | 'STAGE_BANNER'
  | 'MEDIA_PLAY'
  | 'CUE_SHEET_UPDATE'
  | 'SONG_MAP'
  | 'SONG_STATE'
  | 'ERROR';

interface BaseMessage {
  type: MessageType;
  /** 허브 또는 클라이언트가 만든 메시지 ID */
  msgId: string;
  /** 보낸 쪽의 로컬 시각(ms, epoch) */
  sentAt: number;
}

/** 클라이언트가 허브에 등록 */
export interface RegisterMessage extends BaseMessage {
  type: 'REGISTER';
  clientId: string;
  part: CuePart;
  name: string;
}

/** 주기적 생존 신호 (2초) */
export interface HeartbeatMessage extends BaseMessage {
  type: 'HEARTBEAT';
  clientId: string;
}

/** 클라이언트가 시계 보정 요청 */
export interface TimeSyncReqMessage extends BaseMessage {
  type: 'TIME_SYNC_REQ';
  clientId: string;
  clientTimeMs: number;
}

/**
 * 허브가 시계 보정 응답
 * clockOffsetMs에는 신호가 가는 시간이 빠져 있어 이전 SDK만 씁니다.
 * 새 SDK는 hubTimeMs와 clientTimeMs로 직접 계산합니다(sdk/song-sync.ts).
 */
export interface TimeSyncResMessage extends BaseMessage {
  type: 'TIME_SYNC_RES';
  clientId: string;
  hubTimeMs: number;
  clientTimeMs: number;
  clockOffsetMs: number;
}

/** 예정 큐 N초 전 예고 (30초·10초) */
export interface StandbyMessage extends BaseMessage {
  type: 'STANDBY';
  cue: Cue;
  secondsBefore: number;
  hubTimeMs: number;
}

/**
 * 실행 명령
 * executeAt = 허브 시각 + GO_LEAD_MS(200ms)
 */
export interface GoMessage extends BaseMessage {
  type: 'GO';
  cue: Cue;
  executeAt: number;
  hubTimeMs: number;
}

/** 클라이언트가 GO/PANIC 수신을 확인 */
export interface AckMessage extends BaseMessage {
  type: 'ACK';
  clientId: string;
  /** 응답 대상 메시지 ID (GO/PANIC의 msgId) */
  refMsgId: string;
  cueId?: string;
  ok: boolean;
  detail?: string;
}

/** 긴급 정지 → 기본 안전 상태 */
export interface PanicMessage extends BaseMessage {
  type: 'PANIC';
  hubTimeMs: number;
  reason?: string;
}

/** 패닉 직후 허브가 브로드캐스트하는 안전 상태 스냅샷 */
export interface DefaultSafeStateMessage extends BaseMessage {
  type: 'DEFAULT_SAFE_STATE';
  state: DefaultSafeState;
  hubTimeMs: number;
}

/**
 * 리허설 점프: 1~직전 큐 이력을 역산한 조명/BGM/배경 상태
 * 각 파트 앱이 이 스냅샷으로 복원한다
 */
export interface RestoreStateMessage extends BaseMessage {
  type: 'RESTORE_STATE';
  targetCueId: string;
  state: RestoreStateSnapshot;
  hubTimeMs: number;
}

/** 사회자/무대 디스플레이 긴급 배너 */
export interface StageBannerMessage extends BaseMessage {
  type: 'STAGE_BANNER';
  text: string;
  level: 'info' | 'warn' | 'urgent';
  hubTimeMs: number;
}

/** 내장 미디어 출력창에 GO 재생 지시 */
export interface MediaPlayMessage extends BaseMessage {
  type: 'MEDIA_PLAY';
  cue: Cue;
  executeAt: number;
  hubTimeMs: number;
  preloadNextCueId?: string | null;
}

/** 큐시트 변경 알림 (선택) */
export interface CueSheetUpdateMessage extends BaseMessage {
  type: 'CUE_SHEET_UPDATE';
  updatedAt: string;
}

/** 스코어가 보내는 곡의 박 표. 곡이 바뀌거나 박자를 고칠 때 옵니다. */
export interface SongMapMessage extends BaseMessage {
  type: 'SONG_MAP';
  clientId: string;
  songId: string;
  /** 고칠 때마다 늘어납니다 */
  mapVersion: number;
  title: string;
  durationSec: number;
  bpm: number;
  /** 모든 박. position은 마디 안의 순서이며 1이 첫 박 */
  beats: { timeSec: number; position: number }[];
  meters: { timeSec: number; numerator: number; denominator: number }[];
  sections: { id: string; cueId: string | null; timeSec: number; label: string }[];
}

/** 스코어의 재생 상태. 허브 시각이 hubTimeMs일 때 곡의 positionSec초가 들립니다. */
export interface SongStateMessage extends BaseMessage {
  type: 'SONG_STATE';
  clientId: string;
  songId: string;
  mapVersion: number;
  playing: boolean;
  hubTimeMs: number;
  positionSec: number;
  rate: number;
  loop: { startSec: number; endSec: number } | null;
  bpm: number;
  meter: { numerator: number; denominator: number };
  bar: number;
  beat: number | null;
}

export interface ErrorMessage extends BaseMessage {
  type: 'ERROR';
  code: string;
  message: string;
}

export type ProtocolMessage =
  | RegisterMessage
  | HeartbeatMessage
  | TimeSyncReqMessage
  | TimeSyncResMessage
  | StandbyMessage
  | GoMessage
  | AckMessage
  | PanicMessage
  | DefaultSafeStateMessage
  | RestoreStateMessage
  | StageBannerMessage
  | MediaPlayMessage
  | CueSheetUpdateMessage
  | SongMapMessage
  | SongStateMessage
  | ErrorMessage;

export { DEFAULT_SAFE_STATE };

/** 안전한 메시지 ID 생성 */
export function createMsgId(prefix = 'm'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** JSON 문자열 → 프로토콜 메시지 (형식 검사) */
export function parseProtocolMessage(raw: string): ProtocolMessage {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('JSON 파싱 실패');
  }
  if (!data || typeof data !== 'object') {
    throw new Error('메시지는 객체여야 합니다');
  }
  const msg = data as Partial<ProtocolMessage>;
  if (!msg.type || typeof msg.type !== 'string') {
    throw new Error('type 필드가 필요합니다');
  }
  if (!msg.msgId || typeof msg.msgId !== 'string') {
    throw new Error('msgId 필드가 필요합니다');
  }
  if (typeof msg.sentAt !== 'number') {
    throw new Error('sentAt 필드가 필요합니다');
  }
  return msg as ProtocolMessage;
}

export function serializeMessage(msg: ProtocolMessage): string {
  return JSON.stringify(msg);
}
