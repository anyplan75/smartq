/**
 * 로컬 JSON 실시간 자동 백업
 * - 큐시트 변경 시 즉시 저장
 * - 같은 시각에 타임스탬프 백업 사본도 남김
 */

import fs from 'node:fs';
import path from 'node:path';
import type { CueSheet } from '../shared/types.js';

export class CueSheetBackup {
  private readonly dataFile: string;
  private readonly backupDir: string;

  constructor(dataDir: string) {
    this.dataFile = path.join(dataDir, 'cuesheet.json');
    this.backupDir = path.join(dataDir, 'backups');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  loadOrCreate(fallback: CueSheet): CueSheet {
    if (!fs.existsSync(this.dataFile)) {
      this.save(fallback);
      return structuredClone(fallback);
    }
    const raw = fs.readFileSync(this.dataFile, 'utf8');
    return JSON.parse(raw) as CueSheet;
  }

  /** 현재본 저장 + 타임스탬프 백업 */
  save(sheet: CueSheet): void {
    const payload = JSON.stringify(sheet, null, 2);
    fs.writeFileSync(this.dataFile, payload, 'utf8');

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(this.backupDir, `cuesheet_${stamp}.json`);
    fs.writeFileSync(backupPath, payload, 'utf8');
    this.pruneOldBackups(50);
  }

  getDataFilePath(): string {
    return this.dataFile;
  }

  private pruneOldBackups(keep: number): void {
    const files = fs
      .readdirSync(this.backupDir)
      .filter((f) => f.startsWith('cuesheet_') && f.endsWith('.json'))
      .map((f) => ({
        name: f,
        mtime: fs.statSync(path.join(this.backupDir, f)).mtimeMs,
      }))
      .sort((a, b) => b.mtime - a.mtime);

    for (const old of files.slice(keep)) {
      fs.unlinkSync(path.join(this.backupDir, old.name));
    }
  }
}
