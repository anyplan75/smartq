/**
 * HTTP API: /api/go, /api/prev, /api/panic, /api/goto/:cueId, /api/status
 */

import { Router } from 'express';
import type { HubEngine } from './hub-engine.js';
import type { CueSheetStore } from './cuesheet-store.js';
import type { Cue } from '../shared/types.js';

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
      const result = engine.goto(req.params.cueId);
      res.json(result);
    } catch (err) {
      res.status(404).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  /** 큐시트 조회/저장 (허브 UI용) */
  router.get('/cuesheet', (_req, res) => {
    res.json(store.get());
  });

  router.put('/cuesheet', (req, res) => {
    try {
      const sheet = store.replace(req.body);
      res.json(sheet);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.post('/cues', (req, res) => {
    try {
      const cue = req.body as Cue;
      if (!cue?.id) {
        res.status(400).json({ ok: false, error: 'cue.id 가 필요합니다' });
        return;
      }
      res.json(store.upsertCue(cue));
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return router;
}
