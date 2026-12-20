/**
 * 프로토타입 공용 상태 — 맥·아이패드·무대 타이머가 같은 상태를 공유합니다.
 * GO / PANIC / 긴급메시지가 세 화면 모두에 즉시 반영됩니다.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type ReactNode,
} from 'react';
import { createSampleCues } from './sampleCues';
import type {
  BannerLevel,
  CuePart,
  DeviceView,
  LogEntry,
  ProtoCue,
  ProtoState,
  ShowMode,
} from './types';

type Action =
  | { type: 'TICK'; now: number }
  | { type: 'GO' }
  | { type: 'UNDO' }
  | { type: 'PANIC' }
  | { type: 'CLEAR_PANIC' }
  | { type: 'TOGGLE_PAUSE' }
  | { type: 'SET_MODE'; mode: ShowMode }
  | { type: 'OFFSET'; min: -5 | -1 | 1 | 5 }
  | { type: 'GOTO'; id: string }
  | { type: 'SKIP'; id: string }
  | { type: 'JUMP'; id: string }
  | { type: 'BANNER'; text: string; level: BannerLevel }
  | { type: 'CLEAR_BANNER' }
  | { type: 'VOLUME'; value: number }
  | { type: 'LOG'; entry: Omit<LogEntry, 'id'> };

function nextPlayable(
  cues: ProtoCue[],
  fromId: string | null,
): ProtoCue | null {
  const tops = [...cues].sort((a, b) => a.order - b.order);
  if (!fromId) return tops.find((c) => !c.skipped) ?? null;
  const idx = tops.findIndex((c) => c.id === fromId);
  for (let i = idx + 1; i < tops.length; i++) {
    if (!tops[i].skipped) return tops[i];
  }
  return null;
}

function currentOf(state: ProtoState): ProtoCue | null {
  return state.cues.find((c) => c.id === state.currentCueId) ?? null;
}

function pushLog(
  logs: LogEntry[],
  entry: Omit<LogEntry, 'id'>,
): LogEntry[] {
  const row: LogEntry = {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ...entry,
  };
  return [row, ...logs].slice(0, 80);
}

function metersFor(cue: ProtoCue | null): ProtoState['activeMeters'] {
  if (!cue) {
    return [
      { part: 'LIGHTING', label: '조명', level: 0, muted: true },
      { part: 'AUDIO', label: '음향', level: 0, muted: true },
      { part: 'VIDEO', label: '영상', level: 0, muted: true },
    ];
  }
  const base = cue.part === 'ALL' ? 0.72 : 0.55;
  return [
    {
      part: 'LIGHTING',
      label: '조명',
      level: cue.part === 'LIGHTING' || cue.part === 'ALL' ? base : 0.12,
      muted: false,
    },
    {
      part: 'AUDIO',
      label: '음향',
      level: cue.part === 'AUDIO' || cue.part === 'ALL' ? base * 0.9 : 0.08,
      muted: false,
    },
    {
      part: 'VIDEO',
      label: '영상',
      level: cue.part === 'VIDEO' || cue.part === 'ALL' ? base * 0.85 : 0.05,
      muted: false,
    },
  ];
}

function initialState(): ProtoState {
  const cues = createSampleCues();
  const first = cues.find((c) => !c.skipped) ?? cues[0];
  return {
    title: '스마트큐 갈라 쇼 · 샘플',
    showMode: 'REHEARSAL',
    cues,
    currentCueId: first.id,
    currentCueStartedAt: Date.now(),
    scheduleOffsetMin: 0,
    autoFollowPaused: false,
    goLockSec: 1.5,
    goLockedUntil: 0,
    canUndo: false,
    undoStack: [],
    lastPanicAt: null,
    panicActive: false,
    stageBanner: null,
    connectionLamps: {
      ALL: 'gray',
      LIGHTING: 'green',
      AUDIO: 'green',
      VIDEO: 'yellow',
      INTERCOM: 'green',
      SUBTITLE: 'gray',
    },
    activeMeters: metersFor(first),
    masterVolume: 0.78,
    logs: [
      {
        id: 'log_boot',
        at: Date.now(),
        level: 'info',
        message: '프로토타입 샘플 큐시트 로드 (서버 없이 로컬 상태)',
      },
    ],
    mediaIssues: ['c04 · open_main.mp4 경로 확인 권장', '모니터 2 미연결(샘플)'],
    endDeltaSec: 42,
  };
}

function reducer(state: ProtoState, action: Action): ProtoState {
  switch (action.type) {
    case 'TICK': {
      if (state.panicActive) return state;
      const cur = currentOf(state);
      if (!cur || !state.currentCueStartedAt || state.autoFollowPaused) {
        return state;
      }
      const elapsed = (action.now - state.currentCueStartedAt) / 1000;
      if (elapsed < cur.durationSec) return state;
      if (!cur.autoFollow) return state;
      const nxt = nextPlayable(state.cues, cur.id);
      if (!nxt) return state;
      return {
        ...state,
        currentCueId: nxt.id,
        currentCueStartedAt: action.now,
        activeMeters: metersFor(nxt),
        logs: pushLog(state.logs, {
          at: action.now,
          level: 'info',
          message: `자동진행 → #${nxt.order} ${nxt.memo}`,
        }),
      };
    }
    case 'GO': {
      if (state.panicActive) return state;
      if (Date.now() < state.goLockedUntil) return state;
      const cur = currentOf(state);
      const nxt = nextPlayable(state.cues, state.currentCueId);
      if (!nxt) {
        return {
          ...state,
          logs: pushLog(state.logs, {
            at: Date.now(),
            level: 'warn',
            message: 'GO 실패 — 다음 큐 없음',
          }),
        };
      }
      const now = Date.now();
      return {
        ...state,
        panicActive: false,
        undoStack: [
          ...state.undoStack,
          {
            currentCueId: state.currentCueId,
            startedAt: state.currentCueStartedAt,
          },
        ].slice(-20),
        canUndo: true,
        currentCueId: nxt.id,
        currentCueStartedAt: now,
        goLockedUntil: now + state.goLockSec * 1000,
        activeMeters: metersFor(nxt),
        logs: pushLog(state.logs, {
          at: now,
          level: 'go',
          message: `GO → #${nxt.order} ${nxt.memo}${cur ? ` (이전 #${cur.order})` : ''}`,
        }),
      };
    }
    case 'UNDO': {
      if (!state.canUndo || state.undoStack.length === 0) return state;
      const stack = [...state.undoStack];
      const prev = stack.pop()!;
      const cue = state.cues.find((c) => c.id === prev.currentCueId) ?? null;
      const now = Date.now();
      return {
        ...state,
        undoStack: stack,
        canUndo: stack.length > 0,
        currentCueId: prev.currentCueId,
        currentCueStartedAt: prev.startedAt ?? now,
        activeMeters: metersFor(cue),
        logs: pushLog(state.logs, {
          at: now,
          level: 'warn',
          message: `UNDO → ${cue ? `#${cue.order} ${cue.memo}` : '없음'}`,
        }),
      };
    }
    case 'PANIC': {
      const now = Date.now();
      const priorBanner = state.stageBanner;
      const panicText =
        priorBanner?.text && priorBanner.text !== '긴급 정지 · 안전 상태'
          ? `긴급 정지 · ${priorBanner.text}`
          : '긴급 정지 · 안전 상태';
      return {
        ...state,
        panicActive: true,
        lastPanicAt: now,
        autoFollowPaused: true,
        // 카운트다운 고정: 시작 시각을 「지금 − 경과」로 유지하되 TICK이 진행하지 않음
        activeMeters: state.activeMeters.map((m) => ({
          ...m,
          level: 0,
          muted: true,
        })),
        stageBanner: {
          text: panicText,
          level: 'urgent',
          updatedAt: now,
        },
        logs: pushLog(state.logs, {
          at: now,
          level: 'panic',
          message: 'PANIC — DEFAULT_SAFE_STATE 적용 (블랙아웃·뮤트)',
        }),
      };
    }
    case 'CLEAR_PANIC': {
      const cur = currentOf(state);
      let startedAt = state.currentCueStartedAt;
      // 패닉 해제 시 멈췄던 남은 시간부터 다시 흐르게 시작 시각을 보정
      if (cur && state.lastPanicAt && startedAt != null) {
        const remainAtPanic = Math.max(
          0,
          cur.durationSec - (state.lastPanicAt - startedAt) / 1000,
        );
        startedAt = Date.now() - (cur.durationSec - remainAtPanic) * 1000;
      }
      return {
        ...state,
        panicActive: false,
        currentCueStartedAt: startedAt,
        activeMeters: metersFor(cur),
      };
    }
    case 'TOGGLE_PAUSE':
      return {
        ...state,
        autoFollowPaused: !state.autoFollowPaused,
        logs: pushLog(state.logs, {
          at: Date.now(),
          level: 'info',
          message: state.autoFollowPaused
            ? '자동진행 재개'
            : '자동진행 일시정지',
        }),
      };
    case 'SET_MODE':
      return {
        ...state,
        showMode: action.mode,
        logs: pushLog(state.logs, {
          at: Date.now(),
          level: 'info',
          message: action.mode === 'LIVE' ? 'LIVE 모드 잠금' : '리허설 모드',
        }),
      };
    case 'OFFSET': {
      if (state.showMode === 'LIVE') return state;
      return {
        ...state,
        scheduleOffsetMin: state.scheduleOffsetMin + action.min,
        endDeltaSec: state.endDeltaSec + action.min * 60,
        logs: pushLog(state.logs, {
          at: Date.now(),
          level: 'info',
          message: `예정 보정 ${action.min > 0 ? '+' : ''}${action.min}분`,
        }),
      };
    }
    case 'GOTO': {
      const cue = state.cues.find((c) => c.id === action.id);
      if (!cue || cue.skipped) return state;
      const now = Date.now();
      return {
        ...state,
        undoStack: [
          ...state.undoStack,
          {
            currentCueId: state.currentCueId,
            startedAt: state.currentCueStartedAt,
          },
        ].slice(-20),
        canUndo: true,
        currentCueId: cue.id,
        currentCueStartedAt: now,
        panicActive: false,
        activeMeters: metersFor(cue),
        logs: pushLog(state.logs, {
          at: now,
          level: 'info',
          message: `이동 → #${cue.order} ${cue.memo}`,
        }),
      };
    }
    case 'SKIP': {
      if (state.showMode === 'LIVE') return state;
      return {
        ...state,
        cues: state.cues.map((c) =>
          c.id === action.id ? { ...c, skipped: !c.skipped } : c,
        ),
      };
    }
    case 'JUMP': {
      if (state.showMode === 'LIVE') return state;
      const cue = state.cues.find((c) => c.id === action.id);
      if (!cue) return state;
      const now = Date.now();
      return {
        ...state,
        currentCueId: cue.id,
        currentCueStartedAt: now,
        panicActive: false,
        activeMeters: metersFor(cue),
        logs: pushLog(state.logs, {
          at: now,
          level: 'warn',
          message: `리허설 점프 → #${cue.order} ${cue.memo}`,
        }),
      };
    }
    case 'BANNER': {
      const now = Date.now();
      return {
        ...state,
        stageBanner: {
          text: action.text,
          level: action.level,
          updatedAt: now,
        },
        logs: pushLog(state.logs, {
          at: now,
          level: action.level === 'urgent' ? 'warn' : 'info',
          message: `긴급메시지: ${action.text || '(지움)'}`,
        }),
      };
    }
    case 'CLEAR_BANNER':
      return { ...state, stageBanner: null };
    case 'VOLUME':
      return { ...state, masterVolume: action.value };
    case 'LOG':
      return { ...state, logs: pushLog(state.logs, action.entry) };
    default:
      return state;
  }
}

interface StoreApi {
  state: ProtoState;
  nowMs: number;
  view: DeviceView;
  setView: (v: DeviceView) => void;
  remainSec: number;
  current: ProtoCue | null;
  next: ProtoCue | null;
  goLocked: boolean;
  lockRemainMs: number;
  go: () => void;
  undo: () => void;
  panic: () => void;
  clearPanic: () => void;
  togglePause: () => void;
  setMode: (m: ShowMode) => void;
  offset: (m: -5 | -1 | 1 | 5) => void;
  gotoCue: (id: string) => void;
  skipCue: (id: string) => void;
  jumpCue: (id: string) => void;
  sendBanner: (text: string, level?: BannerLevel) => void;
  clearBanner: () => void;
  setVolume: (v: number) => void;
  filteredCues: (part: CuePart | 'ALL') => ProtoCue[];
}

const Ctx = createContext<StoreApi | null>(null);

export function PrototypeProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const [nowMs, setNowMs] = useState(Date.now());
  const [view, setView] = useState<DeviceView>('mac');

  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      dispatch({ type: 'TICK', now });
    }, 100);
    return () => clearInterval(id);
  }, []);

  const current = useMemo(() => currentOf(state), [state]);
  const next = useMemo(
    () => nextPlayable(state.cues, state.currentCueId),
    [state.cues, state.currentCueId],
  );

  const remainSec = useMemo(() => {
    if (!current) return 0;
    if (!state.currentCueStartedAt) return current.durationSec;
    // PANIC 중에는 카운트다운을 그 시점 값으로 고정
    const anchor = state.panicActive && state.lastPanicAt
      ? state.lastPanicAt
      : nowMs;
    const elapsed = (anchor - state.currentCueStartedAt) / 1000;
    return Math.max(0, current.durationSec - elapsed);
  }, [
    current,
    state.currentCueStartedAt,
    state.panicActive,
    state.lastPanicAt,
    nowMs,
  ]);

  const goLocked = nowMs < state.goLockedUntil;
  const lockRemainMs = Math.max(0, state.goLockedUntil - nowMs);

  const go = useCallback(() => dispatch({ type: 'GO' }), []);
  const undo = useCallback(() => dispatch({ type: 'UNDO' }), []);
  const panic = useCallback(() => dispatch({ type: 'PANIC' }), []);
  const clearPanic = useCallback(() => dispatch({ type: 'CLEAR_PANIC' }), []);
  const togglePause = useCallback(() => dispatch({ type: 'TOGGLE_PAUSE' }), []);
  const setMode = useCallback(
    (mode: ShowMode) => dispatch({ type: 'SET_MODE', mode }),
    [],
  );
  const offset = useCallback(
    (min: -5 | -1 | 1 | 5) => dispatch({ type: 'OFFSET', min }),
    [],
  );
  const gotoCue = useCallback((id: string) => dispatch({ type: 'GOTO', id }), []);
  const skipCue = useCallback((id: string) => dispatch({ type: 'SKIP', id }), []);
  const jumpCue = useCallback((id: string) => dispatch({ type: 'JUMP', id }), []);
  const sendBanner = useCallback(
    (text: string, level: BannerLevel = 'urgent') =>
      dispatch({ type: 'BANNER', text, level }),
    [],
  );
  const clearBanner = useCallback(() => dispatch({ type: 'CLEAR_BANNER' }), []);
  const setVolume = useCallback(
    (value: number) => dispatch({ type: 'VOLUME', value }),
    [],
  );
  const filteredCues = useCallback(
    (part: CuePart | 'ALL') => {
      const tops = [...state.cues].sort((a, b) => a.order - b.order);
      if (part === 'ALL') return tops;
      return tops.filter((c) => c.part === part || c.part === 'ALL');
    },
    [state.cues],
  );

  const api: StoreApi = {
    state,
    nowMs,
    view,
    setView,
    remainSec,
    current,
    next,
    goLocked,
    lockRemainMs,
    go,
    undo,
    panic,
    clearPanic,
    togglePause,
    setMode,
    offset,
    gotoCue,
    skipCue,
    jumpCue,
    sendBanner,
    clearBanner,
    setVolume,
    filteredCues,
  };

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useProto(): StoreApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('PrototypeProvider 안에서만 사용하세요');
  return v;
}
