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
  | 'SUBTITLE'
  /** 스마트 스코어. 박자를 보내는 쪽이며 큐의 대상은 아닙니다. */
  | 'SCORE';

/** 큐 실행 방식 */
export type CueKind = 'SINGLE' | 'GROUP_SYNC' | 'GROUP_SEQ';

/** 리허설 / 본공연 */
export type ShowMode = 'REHEARSAL' | 'LIVE';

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
  /** 이 큐가 끝나면 다음 큐를 이어서 실행할지. 아직 동작하지 않아 화면에서 숨겼고, 저장된 값만 그대로 둡니다. */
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
  /** SKIP 처리된 큐 (흐리게 표시, GO 시 건너뜀) */
  skipped?: boolean;
}

/** 큐 payload 안 미디어/자막/복원용 힌트 (관례 키) */
export interface CueMediaPayload {
  /** data/media 아래 상대 경로 또는 절대/URL */
  mediaPath?: string;
  mediaType?: 'video' | 'audio' | 'image' | 'none';
  /** 자막 레이어 텍스트 */
  subtitleText?: string;
  /** 선호 오디오 출력 장치 ID (Electron) */
  audioDeviceId?: string;
  /** 조명 복원 스냅샷 조각 */
  lighting?: Record<string, unknown>;
  /** BGM/음향 복원 */
  bgm?: Record<string, unknown>;
  /** 배경(영상/이미지) 복원 */
  background?: Record<string, unknown>;
}

/** 리허설 점프 시 파트 앱에 보내는 누적 상태 */
export interface RestoreStateSnapshot {
  lighting: Record<string, unknown>;
  bgm: Record<string, unknown>;
  background: Record<string, unknown>;
  subtitleText: string;
  fromCueId: string | null;
  toCueId: string;
  appliedCueIds: string[];
}

export interface MediaValidationIssue {
  level: 'error' | 'warn';
  code: 'FILE_MISSING' | 'MONITOR_CONFLICT' | 'NO_MEDIA' | 'BAD_PATH';
  cueId: string;
  message: string;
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

/** 연결등 표시용 (초록=정상, 노랑=ACK지연, 빨강=끊김, 회색=미등록) */
export type ConnectionLamp = 'green' | 'yellow' | 'red' | 'gray';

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

/** 현장 제어기/허브 운영 설정 */
export interface HubControllerSettings {
  /** GO 뒤 다음 GO를 받지 않는 시간(초). 0.5~3, 기본 1.5. 서버가 재며 모든 기기에 함께 적용됩니다. */
  goLockSec: number;
  /** 자동진행(autoFollow) 일시정지. 아직 동작하지 않으며, 예전 앱(TestFlight b11 이하)이 읽어서 남겨 둡니다. */
  autoFollowPaused: boolean;
  /** 예정 시각 일괄 보정(초). UI의 ±분 버튼이 여기에 누적 */
  scheduleOffsetSec: number;
  /** 리허설 / LIVE */
  showMode: ShowMode;
}

/** 외부 감지 신호로 온 제안. 큐를 움직이지 않으며, 사람이 GO를 눌러야 진행됩니다. */
export interface CueSuggestion {
  id: string;
  /** 신호 이름. 예: SONG_END_SILENCE */
  code: string;
  /** 화면에 보일 한국어 이름 */
  label: string;
  message: string;
  /** 제안이 떴을 때 GO 대상이던 큐. 이 큐가 바뀌면 제안은 사라집니다. */
  cueId: string;
  createdAt: number;
  expiresAt: number;
}

/** 스마트 워쳐 허브 연결 상태 (GET /api/watcher) */
export interface WatcherLinkStatus {
  /** 비어 있으면 꺼짐 */
  url: string;
  reachable: boolean;
  /** 마지막으로 보내려 한 큐 번호 */
  cueNumber: string | null;
  delivery: 'none' | 'sending' | 'ok' | 'failed';
}

/** 허브 런타임 상태 (HTTP /api/status 응답) */
export interface HubStatus {
  hubTimeMs: number;
  port: number;
  cueSheet: CueSheet;
  clients: RegisteredClient[];
  lastGoAt: number | null;
  lastPanicAt: number | null;
  /** 현재 큐가 시작된 시각(ms). 남은시간 계산용 */
  currentCueStartedAt: number | null;
  /** 마지막으로 실제로 나간 큐. 커서와 달리 마지막 큐·SKIP에서도 정확합니다. */
  firedCueId: string | null;
  /** 지금 GO를 누르면 나갈 큐. 마지막 큐까지 보냈으면 null */
  nextGoCueId: string | null;
  /** GO 잠금이 풀릴 때까지 남은 시간(ms). 0이면 열림 */
  goLockRemainMs: number;
  /** 예정 종료 시각(보정 포함, ISO). 없으면 null */
  expectedEndAt: string | null;
  /** 예정 종료 대비 차이(초). +면 여유, -면 지연 */
  endDeltaSec: number | null;
  settings: HubControllerSettings;
  canUndo: boolean;
  pendingAcks: Array<{
    cueId: string;
    clientId: string;
    sentAt: number;
    timedOut: boolean;
  }>;
  /** 파트별 연결등 요약 */
  connectionLamps: Partial<Record<CuePart, ConnectionLamp>>;
  /** 무대/사회자 디스플레이 긴급 메시지 */
  stageBanner: { text: string; level: 'info' | 'warn' | 'urgent'; updatedAt: number } | null;
  /** 지금 띄울 제안. 없으면 null */
  suggestion: CueSuggestion | null;
  warnings: string[];
}

export const DEFAULT_CONTROLLER_SETTINGS: HubControllerSettings = {
  goLockSec: 1.5,
  autoFollowPaused: false,
  scheduleOffsetSec: 0,
  showMode: 'REHEARSAL',
};
