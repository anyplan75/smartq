/**
 * HTTP API — 1단계 제어 + 2단계 현장 제어기용 확장
 */

import { Router } from 'express';
import type { HubEngine } from './hub-engine.js';
import type { CueSheetStore } from './cuesheet-store.js';
import type { Cue, ShowMode } from '../shared/types.js';

function fail(res: import('express').Response, err: unknown, code = 400): void {
  res.status(code).json({
    ok: false,
    error: err instanceof Error ? err.message : String(err),
  });
}

export function createApiRouter(engine: HubEngine, store: CueSheetStore): Router {
  const router = Router();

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

  return router;
}
