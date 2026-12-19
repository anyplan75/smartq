/**
 * 큐시트 메모리 저장소 + 변경 시 자동 백업
 */

import type { Cue, CueSheet } from '../shared/types.js';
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
  const cues: Cue[] = [
    {
      id: 'cue_001',
      order: 1,
      scheduledAt: null,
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
      scheduledAt: null,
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
      scheduledAt: null,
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
  ];

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    title: 'SmartQ Demo',
    cues,
    currentCueId: 'cue_001',
  };
}

export class CueSheetStore {
  private sheet: CueSheet;
  private readonly backup: CueSheetBackup;

  constructor(backup: CueSheetBackup, seed?: CueSheet) {
    this.backup = backup;
    this.sheet = backup.loadOrCreate(seed ?? createDemoCueSheet());
  }

  get(): CueSheet {
    return structuredClone(this.sheet);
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

  moveRelative(delta: -1 | 1): CueSheet {
    const tops = this.topLevelCues();
    if (tops.length === 0) return this.get();
    const currentId = this.sheet.currentCueId;
    let idx = tops.findIndex((c) => c.id === currentId);
    if (idx < 0) idx = 0;
    const nextIdx = Math.max(0, Math.min(tops.length - 1, idx + delta));
    this.sheet.currentCueId = tops[nextIdx].id;
    return this.touch();
  }

  private touch(): CueSheet {
    this.sheet.version += 1;
    this.sheet.updatedAt = new Date().toISOString();
    this.backup.save(this.sheet);
    return this.get();
  }
}
