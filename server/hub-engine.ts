/**
 * 쇼 컨트롤 엔진: GO / PREV / GOTO / PANIC / STANDBY / ACK / UNDO / 모드·보정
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
  DEFAULT_CONTROLLER_SETTINGS,
  DEFAULT_SAFE_STATE,
  type ConnectionLamp,
  type Cue,
  type CuePart,
  type CueSheet,
  type HubControllerSettings,
  type HubStatus,
  type ShowMode,
} from '../shared/types.js';
import { ClientRegistry } from './clients.js';
import { CueSheetStore } from './cuesheet-store.js';
import { hubNow } from './hub-clock.js';
import { computeRestoreState } from './restore-state.js';
import { SuggestionBoard, type SuggestionInput, type SuggestionResult } from './suggestions.js';

interface PendingAck {
  cueId: string;
  clientId: string;
  refMsgId: string;
  sentAt: number;
  timedOut: boolean;
}

export interface GoResult {
  ok: boolean;
  /** 요청한 쪽이 알던 큐와 지금 큐가 다름 */
  conflict?: boolean;
  /** GO 잠금 중 */
  locked?: boolean;
  lockRemainMs?: number;
  cue: Cue | null;
  executeAt: number;
  msgId: string;
  goLockSec: number;
  /** 보내지 않은 까닭. 화면에 그대로 보여 줍니다. */
  error?: string;
}

type UndoEntry = {
  label: string;
  sheet: CueSheet;
  settings: HubControllerSettings;
  currentCueStartedAt: number | null;
  firedCueId: string | null;
};

/** 큐가 바뀐 직후 새 제안을 받지 않는 시간. 감지 신호는 실제 변화보다 1초쯤 늦게 옵니다. */
const SUGGESTION_QUIET_MS = 3000;
/** PANIC 뒤에는 암전·무음이 이어지므로 더 길게 둡니다. */
const SUGGESTION_PANIC_QUIET_MS = 10_000;

const LAMP_PARTS: CuePart[] = ['LIGHTING', 'AUDIO', 'VIDEO', 'INTERCOM', 'SUBTITLE'];

export class HubEngine {
  private lastGoAt: number | null = null;
  /** GO 잠금용 시각. 컴퓨터 시계를 바꿔도 잠금이 길어지지 않도록 켜진 뒤 흐른 시간으로 잽니다. */
  private lastGoTick: number | null = null;
  private lastPanicAt: number | null = null;
  private currentCueStartedAt: number | null = null;
  /** 마지막으로 GO 한 큐 (커서가 아니라 실제로 나간 큐) */
  private firedCueId: string | null = null;
  private settings: HubControllerSettings = { ...DEFAULT_CONTROLLER_SETTINGS };
  private stageBanner: HubStatus['stageBanner'] = null;
  private readonly warnings: string[] = [];
  private readonly pendingAcks: PendingAck[] = [];
  private readonly undoStack: UndoEntry[] = [];
  /** scheduledAt 기반 STANDBY 중복 방지 키 = cueId:secondsBefore */
  private readonly standbySent = new Set<string>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private standbyTimer: NodeJS.Timeout | null = null;
  private ackTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly clients: ClientRegistry,
    private readonly store: CueSheetStore,
    private readonly port: number,
    private readonly suggestions: SuggestionBoard = new SuggestionBoard(),
    /** 나간 큐 번호가 바뀌면 불립니다. GO를 막지 않도록 바로 돌아와야 합니다. */
    private readonly onFiredCueChange: (cueNumber: string) => void = () => undefined,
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
    const sheet = this.store.get();
    const { expectedEndAt, endDeltaSec } = this.computeEndTiming(sheet);
    return {
      hubTimeMs: Date.now(),
      port: this.port,
      cueSheet: sheet,
      clients: this.clients.list(),
      lastGoAt: this.lastGoAt,
      lastPanicAt: this.lastPanicAt,
      currentCueStartedAt: this.currentCueStartedAt,
      firedCueId: this.firedCueId,
      nextGoCueId: this.goTargetId(),
      goLockRemainMs: this.goLockRemainMs(),
      expectedEndAt,
      endDeltaSec,
      settings: { ...this.settings },
      canUndo: this.undoStack.length > 0,
      pendingAcks: this.pendingAcks.map((p) => ({
        cueId: p.cueId,
        clientId: p.clientId,
        sentAt: p.sentAt,
        timedOut: p.timedOut,
      })),
      connectionLamps: this.computeLamps(),
      stageBanner: this.stageBanner ? { ...this.stageBanner } : null,
      suggestion: this.suggestions.visible(this.goTargetId()),
      warnings: [...this.warnings].slice(-50),
    };
  }

  /** 제안을 받아 화면에 띄웁니다. 큐와 커서는 건드리지 않습니다. */
  suggest(input: SuggestionInput): SuggestionResult {
    return this.suggestions.offer(input, this.goTargetId());
  }

  dismissSuggestion(id: string): HubStatus {
    this.suggestions.dismiss(id);
    return this.status();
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

  setMode(mode: ShowMode): HubStatus {
    this.pushUndo('모드 변경');
    this.settings.showMode = mode;
    return this.status();
  }

  setAutoFollowPaused(paused: boolean): HubStatus {
    this.settings.autoFollowPaused = paused;
    return this.status();
  }

  setGoLockSec(sec: number): HubStatus {
    const clamped = Math.min(3, Math.max(0.5, sec));
    this.settings.goLockSec = Math.round(clamped * 10) / 10;
    return this.status();
  }

  /** ±분 일괄 보정: 예정 시각 이동 + 누적 offset */
  adjustScheduleMinutes(minutes: number): HubStatus {
    this.assertEditable('예정 시각 보정');
    this.pushUndo('예정 시각 보정');
    const deltaSec = minutes * 60;
    this.settings.scheduleOffsetSec += deltaSec;
    this.store.shiftSchedules(deltaSec);
    return this.status();
  }

  /**
   * 사람이나 외부 프로그램이 보낸 GO. 잠금 중이면 거절합니다.
   * 자동진행을 서버에 만들 때는 잠금에 걸리지 않도록 go()를 바로 부르면 됩니다.
   *
   * expectedCueId를 주면 나갈 큐가 그 큐일 때만 진행합니다.
   */
  requestGo(cueId?: string, expectedCueId?: string): GoResult {
    if (expectedCueId !== undefined && this.goTargetId() !== expectedCueId) {
      return this.rejectGo('현재 큐가 이미 바뀌어 GO하지 않았습니다', { conflict: true });
    }
    const lockRemainMs = this.goLockRemainMs();
    if (lockRemainMs > 0) {
      return this.rejectGo(
        `방금 GO가 나가 이번 GO는 보내지 않았습니다 (${(lockRemainMs / 1000).toFixed(1)}초 뒤 가능)`,
        { locked: true, lockRemainMs },
      );
    }
    return this.go(cueId);
  }

  go(cueId?: string): GoResult {
    const sheet = this.store.get();
    let targetId = cueId ?? this.goTargetId();
    if (targetId && sheet.cues.find((c) => c.id === targetId)?.skipped) {
      targetId = this.store.nextPlayableId(targetId, 1);
    }
    if (!targetId) {
      return this.rejectGo(
        sheet.cues.length > 0
          ? '보낼 다음 큐가 없습니다. 다시 보내려면 큐를 선택하세요'
          : '큐가 없습니다',
      );
    }
    const cue = sheet.cues.find((c) => c.id === targetId) ?? null;
    if (!cue) return this.rejectGo(`큐 없음: ${targetId}`);

    this.pushUndo('GO');
    // 기기에 보내는 실행 시각은 허브 시각, 화면의 남은 시간과 ACK 경고는 컴퓨터 시각으로 셉니다.
    const startedAt = Date.now();
    const hubTimeMs = hubNow();
    const executeAt = hubTimeMs + GO_LEAD_MS;
    const msgId = createMsgId('go');
    this.dispatchGo(cue, hubTimeMs, executeAt, msgId);

    if (cue.kind === 'GROUP_SYNC' && cue.childIds?.length) {
      for (const childId of cue.childIds) {
        const child = sheet.cues.find((c) => c.id === childId);
        if (!child) continue;
        this.dispatchGo(child, hubTimeMs, executeAt, createMsgId('go'));
      }
    }

    if (cue.kind === 'GROUP_SEQ' && cue.childIds?.length) {
      const firstChild = sheet.cues.find((c) => c.id === cue.childIds![0]);
      if (firstChild) {
        this.dispatchGo(firstChild, hubTimeMs, executeAt, createMsgId('go'));
      }
    }

    this.lastGoAt = startedAt;
    this.lastGoTick = performance.now();
    this.currentCueStartedAt = startedAt;
    this.firedCueId = cue.id;

    // GO 후 커서는 다음 실행 가능 큐로 이동 (쇼 콘솔 관례)
    const next = this.store.nextPlayableId(cue.id, 1);
    this.store.setCurrent(next ?? cue.id);

    // 내장 미디어 출력창용 MEDIA_PLAY (+ 다음 큐 프리로드 힌트)
    const mediaMsg: ProtocolMessage = {
      type: 'MEDIA_PLAY',
      msgId: createMsgId('media'),
      sentAt: startedAt,
      cue,
      executeAt,
      hubTimeMs,
      preloadNextCueId: next,
    };
    this.clients.broadcast(mediaMsg, 'ALL');

    const children = sheet.cues.filter((c) => cue.childIds?.includes(c.id));
    const settleSec = Math.max(...[cue, ...children].map((c) => (c.preWaitSec || 0) + (c.fadeSec || 0)));
    this.suggestions.clear(SUGGESTION_QUIET_MS + settleSec * 1000);
    this.onFiredCueChange(String(cue.order));

    return { ok: true, cue, executeAt, msgId, goLockSec: this.settings.goLockSec };
  }

  prev(): { ok: boolean; currentCueId: string | null } {
    this.pushUndo('PREV');
    const sheet = this.store.moveRelative(-1);
    this.currentCueStartedAt = null;
    this.suggestions.clear();
    return { ok: true, currentCueId: sheet.currentCueId };
  }

  goto(cueId: string): { ok: boolean; currentCueId: string | null } {
    this.pushUndo('GOTO');
    const sheet = this.store.setCurrent(cueId);
    this.currentCueStartedAt = null;
    this.suggestions.clear();
    return { ok: true, currentCueId: sheet.currentCueId };
  }

  undo(): HubStatus {
    const entry = this.undoStack.pop();
    if (!entry) {
      this.pushWarning('UNDO할 항목이 없습니다');
      return this.status();
    }
    this.store.restore(entry.sheet);
    this.settings = { ...entry.settings };
    this.currentCueStartedAt = entry.currentCueStartedAt;
    this.suggestions.clear();
    if (this.firedCueId !== entry.firedCueId) {
      this.firedCueId = entry.firedCueId;
      const fired = entry.sheet.cues.find((c) => c.id === entry.firedCueId);
      this.onFiredCueChange(fired ? String(fired.order) : '-');
    }
    this.pushWarning(`UNDO: ${entry.label}`);
    return this.status();
  }

  skip(cueId: string, skipped = true): HubStatus {
    this.assertEditable('SKIP');
    this.pushUndo(skipped ? 'SKIP' : 'UNSKIP');
    this.store.setSkipped(cueId, skipped);
    this.store.ensurePlayableCurrent();
    return this.status();
  }

  reorder(orderedIds: string[]): HubStatus {
    this.assertEditable('순서 변경');
    this.pushUndo('순서 변경');
    this.store.reorderTopLevel(orderedIds);
    return this.status();
  }

  deleteCue(cueId: string): HubStatus {
    this.assertEditable('삭제');
    this.pushUndo('삭제');
    this.store.deleteCue(cueId);
    return this.status();
  }

  addCue(partial?: Partial<Cue>): HubStatus {
    this.assertEditable('추가');
    this.pushUndo('추가');
    this.store.addCue(partial);
    return this.status();
  }

  updateCue(cue: Cue): HubStatus {
    this.assertEditable('수정');
    this.pushUndo('수정');
    this.store.upsertCue(cue);
    return this.status();
  }

  splitCue(cueId: string): HubStatus {
    this.assertEditable('분할');
    this.pushUndo('분할');
    this.store.splitCue(cueId);
    return this.status();
  }

  mergeCues(cueIdA: string, cueIdB: string): HubStatus {
    this.assertEditable('병합');
    this.pushUndo('병합');
    this.store.mergeCues(cueIdA, cueIdB);
    return this.status();
  }

  /**
   * 리허설 점프: 대상 큐로 커서 이동 + 1~직전 이력 역산 RESTORE_STATE 전송
   */
  jumpTo(cueId: string): HubStatus {
    this.pushUndo('리허설 점프');
    const sheet = this.store.get();
    const snap = computeRestoreState(sheet, cueId);
    const hubTimeMs = Date.now();
    const msg: ProtocolMessage = {
      type: 'RESTORE_STATE',
      msgId: createMsgId('rst'),
      sentAt: hubTimeMs,
      targetCueId: cueId,
      state: snap,
      hubTimeMs,
    };
    this.clients.broadcast(msg, 'ALL');
    this.store.setCurrent(cueId);
    this.currentCueStartedAt = null;
    this.suggestions.clear(SUGGESTION_QUIET_MS);
    this.pushWarning(
      `리허설 점프 → ${cueId} (복원 ${snap.appliedCueIds.length}개 큐 반영)`,
    );
    return this.status();
  }

  setStageBanner(
    text: string,
    level: 'info' | 'warn' | 'urgent' = 'urgent',
  ): HubStatus {
    const hubTimeMs = Date.now();
    this.stageBanner = text.trim()
      ? { text: text.trim(), level, updatedAt: hubTimeMs }
      : null;
    const msg: ProtocolMessage = {
      type: 'STAGE_BANNER',
      msgId: createMsgId('ban'),
      sentAt: hubTimeMs,
      text: this.stageBanner?.text ?? '',
      level,
      hubTimeMs,
    };
    this.clients.broadcast(msg, 'ALL');
    return this.status();
  }

  applyImportedSheet(sheet: CueSheet): HubStatus {
    this.assertEditable('AI/표 가져오기 적용');
    this.pushUndo('가져오기 적용');
    this.store.replace(sheet);
    return this.status();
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
    this.suggestions.clear(SUGGESTION_PANIC_QUIET_MS);
    this.settings.autoFollowPaused = true;
    this.pushWarning(`PANIC 발동: ${reason}`);
    return { ok: true, msgId: panicMsgId };
  }

  private dispatchGo(
    cue: Cue,
    hubTimeMs: number,
    executeAt: number,
    msgId: string,
  ): void {
    const sentAt = Date.now();
    const goMsg: ProtocolMessage = {
      type: 'GO',
      msgId,
      sentAt,
      cue,
      executeAt,
      hubTimeMs,
    };
    for (const client of this.resolveTargets(cue)) {
      this.clients.sendTo(client.clientId, goMsg);
      this.pendingAcks.push({
        cueId: cue.id,
        clientId: client.clientId,
        refMsgId: msgId,
        sentAt,
        timedOut: false,
      });
    }
  }

  private rejectGo(error: string, extra: Partial<GoResult> = {}): GoResult {
    return {
      ok: false,
      cue: null,
      executeAt: 0,
      msgId: '',
      goLockSec: this.settings.goLockSec,
      error,
      ...extra,
    };
  }

  private goLockRemainMs(): number {
    if (this.lastGoTick === null) return 0;
    const elapsed = performance.now() - this.lastGoTick;
    return Math.max(0, Math.ceil(this.settings.goLockSec * 1000 - elapsed));
  }

  /**
   * 지금 GO를 누르면 나갈 큐. 화면·제안 카드·실제 GO가 모두 이 값을 씁니다.
   * 마지막 큐를 보내면 커서가 그 큐에 머뭅니다. 같은 큐가 또 나가지 않도록 그 뒤의 큐를 찾고, 없으면 null입니다.
   */
  private goTargetId(): string | null {
    const cursorId = this.store.get().currentCueId;
    if (this.currentCueStartedAt !== null && cursorId !== null && this.firedCueId === cursorId) {
      return this.store.nextPlayableId(cursorId, 1);
    }
    return this.store.playableCurrentId();
  }

  private assertEditable(action: string): void {
    if (this.settings.showMode === 'LIVE') {
      throw new Error(`LIVE 모드에서는 ${action}을(를) 할 수 없습니다`);
    }
  }

  private pushUndo(label: string): void {
    this.undoStack.push({
      label,
      sheet: this.store.snapshot(),
      settings: { ...this.settings },
      currentCueStartedAt: this.currentCueStartedAt,
      firedCueId: this.firedCueId,
    });
    if (this.undoStack.length > 40) this.undoStack.shift();
  }

  private computeEndTiming(sheet: CueSheet): {
    expectedEndAt: string | null;
    endDeltaSec: number | null;
  } {
    const tops = sheet.cues.filter((c) => !c.parentId && !c.skipped);
    const withSchedule = tops
      .map((c) => ({
        cue: c,
        at: c.scheduledAt ? Date.parse(c.scheduledAt) : NaN,
      }))
      .filter((x) => !Number.isNaN(x.at));

    if (withSchedule.length === 0) {
      // 예정 시각이 없으면 현재부터 남은 duration 합산
      const idx = tops.findIndex((c) => c.id === sheet.currentCueId);
      const from = idx >= 0 ? idx : 0;
      let remain = 0;
      for (let i = from; i < tops.length; i++) remain += tops[i].durationSec;
      if (this.currentCueStartedAt && tops[from]) {
        const elapsed = (Date.now() - this.currentCueStartedAt) / 1000;
        remain = Math.max(0, remain - Math.min(elapsed, tops[from].durationSec));
      }
      const end = Date.now() + remain * 1000;
      return {
        expectedEndAt: new Date(end).toISOString(),
        endDeltaSec: 0,
      };
    }

    const last = withSchedule.reduce((a, b) => (a.at > b.at ? a : b));
    const expectedEndMs = last.at + last.cue.durationSec * 1000;
    // 보정은 scheduledAt에 이미 반영됨. endDelta = 예상종료 - (지금+남은실제)
    const idx = tops.findIndex((c) => c.id === sheet.currentCueId);
    const from = idx >= 0 ? idx : 0;
    let remainSec = 0;
    for (let i = from; i < tops.length; i++) remainSec += tops[i].durationSec;
    if (this.currentCueStartedAt && tops[from]) {
      const elapsed = (Date.now() - this.currentCueStartedAt) / 1000;
      remainSec -= Math.min(elapsed, tops[from].durationSec);
      remainSec = Math.max(0, remainSec);
    }
    const projectedEnd = Date.now() + remainSec * 1000;
    const endDeltaSec = Math.round((expectedEndMs - projectedEnd) / 1000);
    return {
      expectedEndAt: new Date(expectedEndMs).toISOString(),
      endDeltaSec,
    };
  }

  private computeLamps(): Partial<Record<CuePart, ConnectionLamp>> {
    const lamps: Partial<Record<CuePart, ConnectionLamp>> = {};
    for (const part of LAMP_PARTS) {
      const ofPart = this.clients.list().filter((c) => c.part === part || c.part === 'ALL');
      if (ofPart.length === 0) {
        lamps[part] = 'gray';
        continue;
      }
      const online = ofPart.filter((c) => c.state === 'ONLINE');
      if (online.length === 0) {
        lamps[part] = 'red';
        continue;
      }
      const delayed = this.pendingAcks.some(
        (p) =>
          p.timedOut &&
          ofPart.some((c) => c.clientId === p.clientId),
      );
      lamps[part] = delayed ? 'yellow' : 'green';
    }
    return lamps;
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
      if (!cue.scheduledAt || cue.skipped) continue;
      const at = Date.parse(cue.scheduledAt);
      if (Number.isNaN(at)) continue;
      const remainSec = (at - now) / 1000;
      for (const lead of STANDBY_LEAD_SECONDS) {
        const key = `${cue.id}:${lead}`;
        if (this.standbySent.has(key)) continue;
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
