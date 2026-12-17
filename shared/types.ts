/**
 * SmartQ 큐시트(Cue Sheet) 공통 타입
 * 허브·클라이언트·백업 JSON이 모두 이 구조를 사용합니다.
 */

/** 큐가 제어하는 파트(부문) */
export type CuePart =
  | 'ALL'
  | 'LIGHTING'
  | 'AUDIO'
  | 'VIDEO'
  | 'INTERCOM'
  | 'SUBTITLE';

/** 큐 실행 방식 */
export type CueKind = 'SINGLE' | 'GROUP_SYNC' | 'GROUP_SEQ';

/**
 * 개별 큐(Cue)
 * - SINGLE: 한 파트에 한 번 실행
 * - GROUP_SYNC: 여러 자식을 같은 executeAt에 동시 실행
 * - GROUP_SEQ: 자식들을 순서대로 이어서 실행
 */
export interface Cue {
  /** 고유 ID */
  id: string;
  /** 큐시트 안에서의 표시/실행 순서 (작을수록 앞) */
  order: number;
  /** 예정 시각 (ISO 8601 문자열, 없으면 null = 수동 큐) */
  scheduledAt: string | null;
  /** 소요 시간(초) */
  durationSec: number;
  /** 대상 파트 */
  part: CuePart;
  /** 실행 방식 */
  kind: CueKind;
  /** GO 전 대기(초). 스탠바이 기준에도 사용 */
  preWaitSec: number;
  /** 이 큐가 끝나면 다음 큐를 자동으로 이어서 실행할지 */
  autoFollow: boolean;
  /** 페이드 인/아웃 시간(초) */
  fadeSec: number;
  /** 파트별 실제 명령 내용 (장치마다 해석) */
  payload: Record<string, unknown>;
  /** 운영자 메모 */
  memo: string;
  /** GROUP_* 일 때 자식 큐 ID 목록 */
  childIds?: string[];
  /** 부모 그룹 큐 ID (자식인 경우) */
  parentId?: string | null;
}

/** 큐시트 전체 */
export interface CueSheet {
  version: number;
  updatedAt: string;
  title: string;
  cues: Cue[];
  /** 현재 커서(다음에 GO 할 큐) ID. 없으면 null */
  currentCueId: string | null;
}

/** 클라이언트(종단) 연결 상태 */
export type ClientOnlineState = 'ONLINE' | 'OFFLINE' | 'UNKNOWN';

export interface RegisteredClient {
  clientId: string;
  part: CuePart;
  name: string;
  state: ClientOnlineState;
  lastHeartbeatAt: number;
  clockOffsetMs: number;
  connectedAt: number;
}

/** 패닉 시 모든 파트가 돌아갈 기본 안전 상태 */
export const DEFAULT_SAFE_STATE = {
  lighting: { intensity: 0, blackout: true },
  audio: { masterMute: true, level: 0 },
  video: { output: 'black', playing: false },
  intercom: { page: 'idle' },
  subtitle: { visible: false, text: '' },
} as const;

export type DefaultSafeState = typeof DEFAULT_SAFE_STATE;

/** 허브 런타임 상태 (HTTP /api/status 응답) */
export interface HubStatus {
  hubTimeMs: number;
  port: number;
  cueSheet: CueSheet;
  clients: RegisteredClient[];
  lastGoAt: number | null;
  lastPanicAt: number | null;
  pendingAcks: Array<{
    cueId: string;
    clientId: string;
    sentAt: number;
    timedOut: boolean;
  }>;
  warnings: string[];
}
