/** 프로토타입용 큐·상태 타입 (허브 shared/types 와 호환되는 축소판) */

export type CuePart =
  | 'ALL'
  | 'LIGHTING'
  | 'AUDIO'
  | 'VIDEO'
  | 'INTERCOM'
  | 'SUBTITLE';

export type ShowMode = 'REHEARSAL' | 'LIVE';
export type DeviceView = 'mac' | 'ipad' | 'stage';
export type LampColor = 'green' | 'yellow' | 'red' | 'gray';
export type SideTab = 'inspector' | 'cart' | 'log';
export type BannerLevel = 'info' | 'warn' | 'urgent';

export interface ProtoCue {
  id: string;
  order: number;
  scheduledAt: string | null;
  durationSec: number;
  part: CuePart;
  memo: string;
  skipped: boolean;
  autoFollow: boolean;
  /** 활성 시 표시용 미디어/명령 요약 */
  detail: string;
}

export interface LogEntry {
  id: string;
  at: number;
  level: 'info' | 'go' | 'warn' | 'panic';
  message: string;
}

export interface ActiveCueMeter {
  part: CuePart;
  label: string;
  level: number;
  muted: boolean;
}

export interface ProtoState {
  title: string;
  showMode: ShowMode;
  cues: ProtoCue[];
  currentCueId: string | null;
  /** 현재 큐 시작 시각 (ms). GO 시 갱신 */
  currentCueStartedAt: number | null;
  scheduleOffsetMin: number;
  autoFollowPaused: boolean;
  goLockSec: number;
  goLockedUntil: number;
  canUndo: boolean;
  undoStack: Array<{ currentCueId: string | null; startedAt: number | null }>;
  lastPanicAt: number | null;
  panicActive: boolean;
  stageBanner: { text: string; level: BannerLevel; updatedAt: number } | null;
  connectionLamps: Record<CuePart, LampColor>;
  activeMeters: ActiveCueMeter[];
  masterVolume: number;
  logs: LogEntry[];
  mediaIssues: string[];
  endDeltaSec: number;
}
