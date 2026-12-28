/**
 * 큐시트 메모리 저장소 + 변경 시 자동 백업
 */

import type { Cue, CuePart, CueSheet } from '../shared/types.js';
import { CueSheetBackup } from './backup.js';

export function createEmptyCueSheet(title = 'SmartQ Show'): CueSheet {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    title,
    cues: [],
    currentCueId: null,
  };
}

export function createDemoCueSheet(): CueSheet {
  const now = Date.now();
  const cues: Cue[] = [
    {
      id: 'cue_001',
      order: 1,
      scheduledAt: new Date(now + 5 * 60_000).toISOString(),
      durationSec: 5,
      part: 'LIGHTING',
      kind: 'SINGLE',
      preWaitSec: 0,
      autoFollow: false,
      fadeSec: 1,
      payload: { preset: 'house_open' },
      memo: '하우스 오픈',
    },
    {
      id: 'cue_002',
      order: 2,
      scheduledAt: new Date(now + 8 * 60_000).toISOString(),
      durationSec: 3,
      part: 'AUDIO',
      kind: 'SINGLE',
      preWaitSec: 0,
      autoFollow: true,
      fadeSec: 0.5,
      payload: { scene: 'intro_bed' },
      memo: '인트로 배드',
    },
    {
      id: 'cue_003',
      order: 3,
      scheduledAt: new Date(now + 12 * 60_000).toISOString(),
      durationSec: 10,
      part: 'ALL',
      kind: 'GROUP_SYNC',
      preWaitSec: 2,
      autoFollow: false,
      fadeSec: 2,
      payload: { label: 'show_open' },
      memo: '쇼 오픈 동시',
      childIds: ['cue_003a', 'cue_003b'],
    },
    {
      id: 'cue_003a',
      order: 31,
      scheduledAt: null,
      durationSec: 10,
      part: 'VIDEO',
      kind: 'SINGLE',
      preWaitSec: 0,
      autoFollow: false,
      fadeSec: 1,
      payload: { clip: 'open_main' },
      memo: '오프닝 영상',
      parentId: 'cue_003',
    },
    {
      id: 'cue_003b',
      order: 32,
      scheduledAt: null,
      durationSec: 10,
      part: 'SUBTITLE',
      kind: 'SINGLE',
      preWaitSec: 0,
      autoFollow: false,
      fadeSec: 0,
      payload: { text: 'Welcome' },
      memo: '환영 자막',
      parentId: 'cue_003',
    },
    {
      id: 'cue_004',
      order: 4,
      scheduledAt: new Date(now + 25 * 60_000).toISOString(),
      durationSec: 8,
      part: 'INTERCOM',
      kind: 'SINGLE',
      preWaitSec: 0,
      autoFollow: false,
      fadeSec: 0,
      payload: { page: 'stage_ready' },
      memo: '무대 준비 콜',
    },
  ];

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    title: 'SmartQ Demo',
    cues,
    currentCueId: 'cue_001',
  };
}

function newCueId(prefix = 'cue'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export class CueSheetStore {
  private sheet: CueSheet;
  private readonly backup: CueSheetBackup;

  constructor(backup: CueSheetBackup, seed?: CueSheet) {
    this.backup = backup;
    this.sheet = backup.loadOrCreate(seed ?? createDemoCueSheet());
    // 구버전 JSON에 skipped 필드가 없어도 동작
    for (const c of this.sheet.cues) {
      if (c.skipped === undefined) c.skipped = false;
    }
  }

  get(): CueSheet {
    return structuredClone(this.sheet);
  }

  /** 스냅샷(UNDO용) — 깊은 복사 */
  snapshot(): CueSheet {
    return structuredClone(this.sheet);
  }

  restore(snap: CueSheet): CueSheet {
    this.sheet = structuredClone(snap);
    this.sheet.version += 1;
    this.sheet.updatedAt = new Date().toISOString();
    this.backup.save(this.sheet);
    return this.get();
  }

  replace(next: CueSheet): CueSheet {
    this.sheet = {
      ...next,
      version: this.sheet.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.backup.save(this.sheet);
    return this.get();
  }

  upsertCue(cue: Cue): CueSheet {
    const idx = this.sheet.cues.findIndex((c) => c.id === cue.id);
    if (idx >= 0) this.sheet.cues[idx] = cue;
    else this.sheet.cues.push(cue);
    this.sheet.cues.sort((a, b) => a.order - b.order);
    return this.touch();
  }

  deleteCue(cueId: string): CueSheet {
    const cue = this.sheet.cues.find((c) => c.id === cueId);
    if (!cue) throw new Error(`큐를 찾을 수 없습니다: ${cueId}`);
    if (cue.parentId) throw new Error('자식 큐는 부모에서 관리합니다');

    const removeIds = new Set<string>([cueId, ...(cue.childIds ?? [])]);
    this.sheet.cues = this.sheet.cues.filter((c) => !removeIds.has(c.id));
    if (this.sheet.currentCueId && removeIds.has(this.sheet.currentCueId)) {
      const tops = this.topLevelCues();
      this.sheet.currentCueId = tops[0]?.id ?? null;
    }
    this.renumberTopOrders();
    return this.touch();
  }

  setSkipped(cueId: string, skipped: boolean): CueSheet {
    const cue = this.sheet.cues.find((c) => c.id === cueId);
    if (!cue) throw new Error(`큐를 찾을 수 없습니다: ${cueId}`);
    cue.skipped = skipped;
    return this.touch();
  }

  /**
   * 최상위 큐 순서 재배치 (LIVE에서는 엔진이 차단)
   * orderedIds: 새 순서의 최상위 ID 목록
   */
  reorderTopLevel(orderedIds: string[]): CueSheet {
    const tops = this.topLevelCues();
    const set = new Set(tops.map((c) => c.id));
    if (orderedIds.length !== set.size || orderedIds.some((id) => !set.has(id))) {
      throw new Error('순서 목록이 최상위 큐와 일치하지 않습니다');
    }
    orderedIds.forEach((id, i) => {
      const cue = this.sheet.cues.find((c) => c.id === id);
      if (cue) cue.order = (i + 1) * 10;
    });
    this.sheet.cues.sort((a, b) => a.order - b.order);
    return this.touch();
  }

  /** 예정 시각 일괄 보정(초) */
  shiftSchedules(deltaSec: number): CueSheet {
    for (const cue of this.sheet.cues) {
      if (!cue.scheduledAt) continue;
      const t = Date.parse(cue.scheduledAt);
      if (Number.isNaN(t)) continue;
      cue.scheduledAt = new Date(t + deltaSec * 1000).toISOString();
    }
    return this.touch();
  }

  /**
   * 큐 분할: 원본 duration을 반으로, 뒤에 새 큐 삽입
   */
  splitCue(cueId: string): CueSheet {
    const cue = this.sheet.cues.find((c) => c.id === cueId);
    if (!cue || cue.parentId) throw new Error('분할할 최상위 큐가 없습니다');
    const half = Math.max(1, Math.floor(cue.durationSec / 2));
    const rest = Math.max(1, cue.durationSec - half);
    cue.durationSec = half;

    const clone: Cue = {
      ...structuredClone(cue),
      id: newCueId('cue'),
      order: cue.order + 0.5,
      durationSec: rest,
      memo: `${cue.memo} (분할)`,
      childIds: undefined,
      parentId: null,
      skipped: false,
    };
    this.sheet.cues.push(clone);
    this.renumberTopOrders();
    return this.touch();
  }

  /**
   * 연속 두 최상위 큐 병합 (첫 큐에 duration 합산, 둘째 삭제)
   */
  mergeCues(cueIdA: string, cueIdB: string): CueSheet {
    const tops = this.topLevelCues();
    const a = tops.find((c) => c.id === cueIdA);
    const b = tops.find((c) => c.id === cueIdB);
    if (!a || !b) throw new Error('병합할 최상위 큐 두 개가 필요합니다');
    const ia = tops.findIndex((c) => c.id === cueIdA);
    const ib = tops.findIndex((c) => c.id === cueIdB);
    if (Math.abs(ia - ib) !== 1) throw new Error('인접한 큐만 병합할 수 있습니다');

    const first = ia < ib ? a : b;
    const second = ia < ib ? b : a;
    first.durationSec += second.durationSec;
    first.memo = `${first.memo} + ${second.memo}`;
    first.part = first.part === second.part ? first.part : ('ALL' as CuePart);
    return this.deleteCue(second.id);
  }

  addCue(partial?: Partial<Cue>): CueSheet {
    const tops = this.topLevelCues();
    const maxOrder = tops.reduce((m, c) => Math.max(m, c.order), 0);
    const cue: Cue = {
      order: maxOrder + 10,
      scheduledAt: null,
      durationSec: 5,
      part: 'ALL',
      kind: 'SINGLE',
      preWaitSec: 0,
      autoFollow: false,
      fadeSec: 0,
      payload: {},
      memo: '새 큐',
      skipped: false,
      ...partial,
      id: partial?.id ?? newCueId('cue'),
    };
    this.sheet.cues.push(cue);
    if (!this.sheet.currentCueId) this.sheet.currentCueId = cue.id;
    return this.touch();
  }

  setCurrent(cueId: string | null): CueSheet {
    if (cueId && !this.sheet.cues.some((c) => c.id === cueId)) {
      throw new Error(`큐를 찾을 수 없습니다: ${cueId}`);
    }
    this.sheet.currentCueId = cueId;
    return this.touch();
  }

  getCurrentCue(): Cue | null {
    if (!this.sheet.currentCueId) return null;
    return this.sheet.cues.find((c) => c.id === this.sheet.currentCueId) ?? null;
  }

  /** 최상위 큐만 (자식 제외) 순서대로 */
  topLevelCues(): Cue[] {
    return this.sheet.cues
      .filter((c) => !c.parentId)
      .sort((a, b) => a.order - b.order);
  }

  /** SKIP되지 않은 다음 최상위 큐 */
  nextPlayableId(fromId: string | null, dir: 1 | -1 = 1): string | null {
    const tops = this.topLevelCues();
    if (tops.length === 0) return null;
    let idx = fromId ? tops.findIndex((c) => c.id === fromId) : -1;
    if (idx < 0) idx = dir === 1 ? -1 : tops.length;
    let i = idx + dir;
    while (i >= 0 && i < tops.length) {
      if (!tops[i].skipped) return tops[i].id;
      i += dir;
    }
    return null;
  }

  moveRelative(delta: -1 | 1): CueSheet {
    const next = this.nextPlayableId(this.sheet.currentCueId, delta);
    if (next) this.sheet.currentCueId = next;
    return this.touch();
  }

  /** 지금 GO를 누르면 나갈 큐. 커서가 SKIP된 큐에 있으면 다음 큐입니다. 커서는 옮기지 않습니다. */
  playableCurrentId(): string | null {
    const cur = this.getCurrentCue();
    if (cur && !cur.skipped && !cur.parentId) return cur.id;
    return this.nextPlayableId(this.sheet.currentCueId, 1) ?? this.nextPlayableId(null, 1);
  }

  /** 현재가 skip이면 다음 playable로 보정 */
  ensurePlayableCurrent(): CueSheet {
    const playable = this.playableCurrentId();
    if (playable === this.sheet.currentCueId) return this.get();
    this.sheet.currentCueId = playable;
    return this.touch();
  }

  private renumberTopOrders(): void {
    const tops = this.topLevelCues();
    tops.forEach((c, i) => {
      c.order = (i + 1) * 10;
    });
    this.sheet.cues.sort((a, b) => a.order - b.order);
  }

  private touch(): CueSheet {
    this.sheet.version += 1;
    this.sheet.updatedAt = new Date().toISOString();
    this.backup.save(this.sheet);
    return this.get();
  }
}
