/**
 * HTTP API — 1·2단계 제어 + 3단계 AI/미디어/점프/무대
 */

import path from 'node:path';
import fs from 'node:fs';
import { Router } from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import type { HubEngine } from './hub-engine.js';
import type { CueSheetStore } from './cuesheet-store.js';
import type { Cue, CueSheet, ShowMode } from '../shared/types.js';
import { importWithAi } from './ai-import.js';
import { validateMedia, type MonitorUsage } from './media-validate.js';

function fail(res: import('express').Response, err: unknown, code = 400): void {
  res.status(code).json({
    ok: false,
    error: err instanceof Error ? err.message : String(err),
  });
}

export function createApiRouter(
  engine: HubEngine,
  store: CueSheetStore,
  opts: { dataDir: string; mediaDir: string; publicBaseUrl?: string },
): Router {
  const router = Router();
  fs.mkdirSync(opts.mediaDir, { recursive: true });
  fs.mkdirSync(path.join(opts.dataDir, 'uploads'), { recursive: true });

  const upload = multer({
    dest: path.join(opts.dataDir, 'uploads'),
    limits: { fileSize: 25 * 1024 * 1024 },
  });

  router.get('/status', (_req, res) => {
    res.json(engine.status());
  });

  router.post('/go', (req, res) => {
    const cueId = typeof req.body?.cueId === 'string' ? req.body.cueId : undefined;
    const result = engine.go(cueId);
    res.status(result.ok ? 200 : 400).json(result);
  });

  router.post('/prev', (_req, res) => {
    res.json(engine.prev());
  });

  router.post('/panic', (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'operator';
    res.json(engine.panic(reason));
  });

  router.post('/goto/:cueId', (req, res) => {
    try {
      res.json(engine.goto(req.params.cueId));
    } catch (err) {
      fail(res, err, 404);
    }
  });

  router.post('/undo', (_req, res) => {
    res.json(engine.undo());
  });

  router.post('/mode', (req, res) => {
    const mode = req.body?.mode as ShowMode;
    if (mode !== 'REHEARSAL' && mode !== 'LIVE') {
      fail(res, new Error('mode는 REHEARSAL 또는 LIVE'));
      return;
    }
    res.json(engine.setMode(mode));
  });

  router.post('/offset', (req, res) => {
    try {
      const minutes = Number(req.body?.minutes);
      if (![ -5, -1, 1, 5 ].includes(minutes)) {
        fail(res, new Error('minutes는 -5, -1, +1, +5만 허용'));
        return;
      }
      res.json(engine.adjustScheduleMinutes(minutes));
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/auto-follow', (req, res) => {
    const paused = Boolean(req.body?.paused);
    res.json(engine.setAutoFollowPaused(paused));
  });

  router.post('/settings', (req, res) => {
    if (typeof req.body?.goLockSec === 'number') {
      res.json(engine.setGoLockSec(req.body.goLockSec));
      return;
    }
    fail(res, new Error('goLockSec(0.5~3)이 필요합니다'));
  });

  router.post('/skip/:cueId', (req, res) => {
    try {
      const skipped = req.body?.skipped === false ? false : true;
      res.json(engine.skip(req.params.cueId, skipped));
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/reorder', (req, res) => {
    try {
      const orderedIds = req.body?.orderedIds;
      if (!Array.isArray(orderedIds) || orderedIds.some((x) => typeof x !== 'string')) {
        fail(res, new Error('orderedIds: string[] 가 필요합니다'));
        return;
      }
      res.json(engine.reorder(orderedIds));
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/cues', (req, res) => {
    try {
      res.json(engine.addCue(req.body as Partial<Cue>));
    } catch (err) {
      fail(res, err);
    }
  });

  router.put('/cues/:cueId', (req, res) => {
    try {
      const cue = { ...(req.body as Cue), id: req.params.cueId };
      res.json(engine.updateCue(cue));
    } catch (err) {
      fail(res, err);
    }
  });

  router.delete('/cues/:cueId', (req, res) => {
    try {
      res.json(engine.deleteCue(req.params.cueId));
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/cues/:cueId/split', (req, res) => {
    try {
      res.json(engine.splitCue(req.params.cueId));
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/cues/merge', (req, res) => {
    try {
      const { cueIdA, cueIdB } = req.body ?? {};
      if (typeof cueIdA !== 'string' || typeof cueIdB !== 'string') {
        fail(res, new Error('cueIdA, cueIdB 가 필요합니다'));
        return;
      }
      res.json(engine.mergeCues(cueIdA, cueIdB));
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/cuesheet', (_req, res) => {
    res.json(store.get());
  });

  router.put('/cuesheet', (req, res) => {
    try {
      if (engine.status().settings.showMode === 'LIVE') {
        fail(res, new Error('LIVE 모드에서는 큐시트 전체를 바꿀 수 없습니다'));
        return;
      }
      res.json(store.replace(req.body));
    } catch (err) {
      fail(res, err);
    }
  });

  /** 리허설 점프 */
  router.post('/jump/:cueId', (req, res) => {
    try {
      res.json(engine.jumpTo(req.params.cueId));
    } catch (err) {
      fail(res, err);
    }
  });

  /** 무대 긴급 배너 */
  router.post('/stage-banner', (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    const level = (req.body?.level as 'info' | 'warn' | 'urgent') || 'urgent';
    res.json(engine.setStageBanner(text, level));
  });

  /** 미디어 사전 검증 */
  router.post('/media/validate', (req, res) => {
    const monitors = (Array.isArray(req.body?.monitors)
      ? req.body.monitors
      : []) as MonitorUsage[];
    const issues = validateMedia(store.get(), opts.mediaDir, monitors);
    res.json({ ok: true, issues });
  });

  /** AI/표 큐시트 업로드 → 미리보기 */
  router.post('/import/preview', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        fail(res, new Error('file 필드가 필요합니다'));
        return;
      }
      const result = await importWithAi({
        filePath: req.file.path,
        mime: req.file.mimetype,
        originalName: req.file.originalname,
      });
      // 임시 업로드 정리
      fs.unlink(req.file.path, () => undefined);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      fail(res, err);
    }
  });

  /** 미리보기 편집본을 실제 큐시트로 적용 */
  router.post('/import/apply', (req, res) => {
    try {
      const sheet = req.body?.previewSheet as CueSheet;
      if (!sheet?.cues) {
        fail(res, new Error('previewSheet 가 필요합니다'));
        return;
      }
      res.json(engine.applyImportedSheet(sheet));
    } catch (err) {
      fail(res, err);
    }
  });

  /** 스테이지 디스플레이용 QR (데이터 URL) */
  router.get('/stage-qr', async (req, res) => {
    try {
      const base =
        (typeof req.query.base === 'string' && req.query.base) ||
        opts.publicBaseUrl ||
        `${req.protocol}://${req.get('host')}`;
      const url = `${base.replace(/\/$/, '')}/stage-display`;
      const dataUrl = await QRCode.toDataURL(url, { margin: 1, width: 280 });
      res.json({ ok: true, url, dataUrl });
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}
