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
import { isAiApiKeyConfigured, saveAiApiKey } from './ai-secrets.js';
import { parseSuggestionInput } from './suggestions.js';
import type { WatcherLink } from './watcher-link.js';
import { validateMedia, type MonitorUsage } from './media-validate.js';

function fail(res: import('express').Response, err: unknown, code = 400): void {
  res.status(code).json({
    ok: false,
    error: err instanceof Error ? err.message : String(err),
  });
}

/** 업로드 파일명 정리 (경로 분리·위험 문자 제거) */
function safeMediaFilename(original: string): string {
  const base = path.basename(original).replace(/[^\w.\-가-힣()+\s]/gu, '_');
  const cleaned = base.replace(/\s+/g, '_').replace(/^\.+/, '') || 'media';
  return cleaned.slice(0, 180);
}

function guessMediaType(name: string): 'video' | 'audio' | 'image' | 'none' {
  const ext = path.extname(name).toLowerCase();
  if (['.mp4', '.webm', '.mov', '.m4v', '.mkv'].includes(ext)) return 'video';
  if (['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.flac'].includes(ext)) return 'audio';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].includes(ext)) return 'image';
  return 'none';
}

export function createApiRouter(
  engine: HubEngine,
  store: CueSheetStore,
  watcher: WatcherLink,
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
    const expectedCueId =
      typeof req.body?.expectedCueId === 'string' ? req.body.expectedCueId : undefined;
    const result = engine.requestGo(cueId, expectedCueId);
    res.status(result.ok ? 200 : result.conflict || result.locked ? 409 : 400).json(result);
  });

  /** 외부 감지 신호 → 제안 카드. 큐를 진행시키지 않습니다. */
  router.post('/suggestions', (req, res) => {
    try {
      res.json({ ok: true, ...engine.suggest(parseSuggestionInput(req.body)) });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/suggestions/:id/dismiss', (req, res) => {
    res.json(engine.dismissSuggestion(req.params.id));
  });

  /** 스마트 워쳐 허브 주소 (GO 한 큐 번호를 알려 줄 곳) */
  router.get('/watcher', async (_req, res) => {
    res.json(await watcher.status());
  });

  router.put('/watcher', async (req, res) => {
    try {
      watcher.setUrl(typeof req.body?.url === 'string' ? req.body.url : '');
      res.json(await watcher.status());
    } catch (err) {
      fail(res, err);
    }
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

  /** OpenAI 키 설정 여부만 (키 문자열은 절대 응답하지 않음) */
  router.get('/ai-key', (_req, res) => {
    res.json({
      ok: true,
      configured: isAiApiKeyConfigured(opts.dataDir),
      provider: 'openai',
      hint: '사진·PDF 가져오기용. CSV·XLSX는 키 없이 됩니다.',
    });
  });

  /** OpenAI 키 저장·삭제 — dataDir/secrets/openai-api-key (로컬만, 코드에 넣지 않음) */
  router.put('/ai-key', (req, res) => {
    try {
      const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey : '';
      const result = saveAiApiKey(opts.dataDir, apiKey);
      res.json({
        ok: true,
        configured: result.configured,
        provider: 'openai',
        message: result.configured
          ? 'OpenAI 키를 저장했습니다. 사진·PDF 가져오기에 바로 쓰입니다.'
          : 'OpenAI 키를 지웠습니다.',
      });
    } catch (err) {
      fail(res, err);
    }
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

  /** data/media 파일 목록 */
  router.get('/media', (_req, res) => {
    try {
      const names = fs
        .readdirSync(opts.mediaDir, { withFileTypes: true })
        .filter((d) => d.isFile() && !d.name.startsWith('.'))
        .map((d) => d.name)
        .sort((a, b) => a.localeCompare(b, 'ko'));
      const files = names.map((name) => {
        const abs = path.join(opts.mediaDir, name);
        const st = fs.statSync(abs);
        return {
          name,
          size: st.size,
          mtimeMs: st.mtimeMs,
          mediaType: guessMediaType(name),
        };
      });
      res.json({ ok: true, files });
    } catch (err) {
      fail(res, err, 500);
    }
  });

  /** 미디어 파일 업로드 → data/media */
  const mediaUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, opts.mediaDir),
      filename: (_req, file, cb) => cb(null, safeMediaFilename(file.originalname)),
    }),
    limits: { fileSize: 512 * 1024 * 1024 },
  });

  router.post('/media/upload', mediaUpload.single('file'), (req, res) => {
    try {
      if (!req.file) {
        fail(res, new Error('file 필드가 필요합니다'));
        return;
      }
      res.json({
        ok: true,
        file: {
          name: req.file.filename,
          size: req.file.size,
          mediaType: guessMediaType(req.file.filename),
        },
      });
    } catch (err) {
      fail(res, err);
    }
  });

  /** 미디어 파일 삭제 */
  router.delete('/media/:name', (req, res) => {
    try {
      const name = path.basename(req.params.name);
      if (!name || name !== req.params.name || name.includes('..')) {
        fail(res, new Error('잘못된 파일 이름'));
        return;
      }
      const root = path.resolve(opts.mediaDir);
      const abs = path.join(root, name);
      if (!abs.startsWith(root + path.sep)) {
        fail(res, new Error('경로가 허용되지 않습니다'));
        return;
      }
      if (!fs.existsSync(abs)) {
        fail(res, new Error('파일이 없습니다'), 404);
        return;
      }
      fs.unlinkSync(abs);
      res.json({ ok: true, name });
    } catch (err) {
      fail(res, err);
    }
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
