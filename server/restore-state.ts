/**
 * 리허설 점프용 상태 역산
 * 선택 큐 직전까지의 최상위 큐 payload를 순서대로 덮어써
 * 조명/BGM/배경/자막 스냅샷을 만든다.
 */

import type { Cue, CueSheet, RestoreStateSnapshot } from '../shared/types.js';

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

export function computeRestoreState(
  sheet: CueSheet,
  targetCueId: string,
): RestoreStateSnapshot {
  const tops = sheet.cues
    .filter((c) => !c.parentId && !c.skipped)
    .sort((a, b) => a.order - b.order);

  const targetIdx = tops.findIndex((c) => c.id === targetCueId);
  if (targetIdx < 0) {
    throw new Error(`점프 대상 큐를 찾을 수 없습니다: ${targetCueId}`);
  }

  const lighting: Record<string, unknown> = { intensity: 0, blackout: true };
  const bgm: Record<string, unknown> = { masterMute: true, level: 0, scene: null };
  const background: Record<string, unknown> = {
    output: 'black',
    playing: false,
    mediaPath: null,
  };
  let subtitleText = '';
  const appliedCueIds: string[] = [];

  // 1 ~ 직전 큐만 적용 (대상 큐 직전)
  for (let i = 0; i < targetIdx; i++) {
    applyCuePayload(tops[i], lighting, bgm, background, (t) => {
      subtitleText = t;
    });
    appliedCueIds.push(tops[i].id);
  }

  return {
    lighting,
    bgm,
    background,
    subtitleText,
    fromCueId: appliedCueIds.length ? appliedCueIds[appliedCueIds.length - 1] : null,
    toCueId: targetCueId,
    appliedCueIds,
  };
}

function applyCuePayload(
  cue: Cue,
  lighting: Record<string, unknown>,
  bgm: Record<string, unknown>,
  background: Record<string, unknown>,
  setSubtitle: (t: string) => void,
): void {
  const p = cue.payload ?? {};
  const light = asRecord(p.lighting);
  const audio = asRecord(p.bgm ?? p.audio);
  const bg = asRecord(p.background ?? p.video);

  Object.assign(lighting, light);
  Object.assign(bgm, audio);
  Object.assign(background, bg);

  if (typeof p.subtitleText === 'string') setSubtitle(p.subtitleText);
  if (typeof p.mediaPath === 'string' && p.mediaPath) {
    background.mediaPath = p.mediaPath;
    background.mediaType = p.mediaType ?? 'video';
  }
  // 파트 힌트
  if (cue.part === 'LIGHTING' && Object.keys(light).length === 0 && p.preset) {
    lighting.preset = p.preset;
    lighting.blackout = false;
  }
  if (cue.part === 'AUDIO' && Object.keys(audio).length === 0 && p.scene) {
    bgm.scene = p.scene;
    bgm.masterMute = false;
  }
  if (cue.part === 'SUBTITLE' && typeof p.text === 'string') {
    setSubtitle(p.text);
  }
}
