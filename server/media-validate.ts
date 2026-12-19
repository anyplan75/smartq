/**
 * 미디어 사전 검증: 파일 누락·경로 이상·모니터 충돌 경고
 */

import fs from 'node:fs';
import path from 'node:path';
import type { CueSheet, MediaValidationIssue } from '../shared/types.js';

export interface MonitorUsage {
  displayId: number;
  role: 'controller' | 'output' | 'stage';
}

export function validateMedia(
  sheet: CueSheet,
  mediaRoot: string,
  monitors: MonitorUsage[] = [],
): MediaValidationIssue[] {
  const issues: MediaValidationIssue[] = [];

  for (const cue of sheet.cues) {
    if (cue.parentId || cue.skipped) continue;
    const mediaPath = cue.payload?.mediaPath;
    if (typeof mediaPath !== 'string' || !mediaPath.trim()) {
      if (cue.part === 'VIDEO' || cue.part === 'AUDIO') {
        issues.push({
          level: 'warn',
          code: 'NO_MEDIA',
          cueId: cue.id,
          message: `${cue.memo || cue.id}: 미디어 경로가 없습니다`,
        });
      }
      continue;
    }

    if (mediaPath.includes('..')) {
      issues.push({
        level: 'error',
        code: 'BAD_PATH',
        cueId: cue.id,
        message: `${cue.id}: 경로에 '..' 가 포함되어 안전하지 않습니다`,
      });
      continue;
    }

    const abs = path.isAbsolute(mediaPath)
      ? mediaPath
      : path.join(mediaRoot, mediaPath);
    if (!fs.existsSync(abs)) {
      issues.push({
        level: 'error',
        code: 'FILE_MISSING',
        cueId: cue.id,
        message: `${cue.memo || cue.id}: 파일 없음 → ${mediaPath}`,
      });
    }
  }

  // 같은 디스플레이에 output+stage 동시 배정 등
  const byDisplay = new Map<number, MonitorUsage[]>();
  for (const m of monitors) {
    const list = byDisplay.get(m.displayId) ?? [];
    list.push(m);
    byDisplay.set(m.displayId, list);
  }
  for (const [id, list] of byDisplay) {
    const roles = new Set(list.map((x) => x.role));
    if (roles.has('output') && roles.has('stage')) {
      issues.push({
        level: 'warn',
        code: 'MONITOR_CONFLICT',
        cueId: '*',
        message: `모니터 #${id}: 미디어 출력과 스테이지 디스플레이가 겹칩니다`,
      });
    }
    if (roles.has('controller') && roles.has('output') && list.length > 1) {
      issues.push({
        level: 'warn',
        code: 'MONITOR_CONFLICT',
        cueId: '*',
        message: `모니터 #${id}: 제어기와 미디어 출력이 같은 화면입니다`,
      });
    }
  }

  return issues;
}
