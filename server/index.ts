/**
 * SmartQ 중앙 허브 서버
 * - Express HTTP (제어 API)
 * - WebSocket (REGISTER / HEARTBEAT / TIME_SYNC / STANDBY / GO / ACK / PANIC)
 * - 기본 포트 8080, 로컬망 단독 동작
 * - Electron 패키지에서도 startHubServer()로 같은 프로세스로 기동 가능
 */

import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  createMsgId,
  parseProtocolMessage,
  type ProtocolMessage,
} from '../shared/protocol.js';
import { CueSheetBackup } from './backup.js';
import { ClientRegistry } from './clients.js';
import { CueSheetStore } from './cuesheet-store.js';
import { hubNow } from './hub-clock.js';
import { HubEngine } from './hub-engine.js';
import { createApiRouter } from './routes.js';
import { loadAiApiKey } from './ai-secrets.js';
import { SuggestionBoard, readSuggestionTtlSec } from './suggestions.js';
import { WatcherLink } from './watcher-link.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** 프로젝트 루트 (tsx: server/ · 빌드: dist-server/server/ · 패키지: SMARTQ_ROOT) */
export function resolveHubRoot(): string {
  if (process.env.SMARTQ_ROOT) return process.env.SMARTQ_ROOT;
  const norm = __dirname.replace(/\\/g, '/');
  if (norm.endsWith('/dist-server/server')) {
    return path.resolve(__dirname, '../..');
  }
  return path.resolve(__dirname, '..');
}

export interface HubServerHandle {
  port: number;
  host: string;
  dataDir: string;
  close: () => Promise<void>;
}

/**
 * 허브 HTTP+WS 서버를 시작합니다. Electron·CLI 공통 진입점.
 */
export async function startHubServer(): Promise<HubServerHandle> {
  const ROOT = resolveHubRoot();
  const PORT = Number(process.env.SMARTQ_PORT || 8080);
  const HOST = process.env.SMARTQ_HOST || '0.0.0.0';
  const DATA_DIR =
    process.env.SMARTQ_DATA_DIR || path.join(ROOT, 'data');
  const HUB_TOKEN = process.env.SMARTQ_HUB_TOKEN || '';

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', (req, res, next) => {
    if (!HUB_TOKEN) return next();
    const header = req.header('x-smartq-token') || '';
    const query = typeof req.query.token === 'string' ? req.query.token : '';
    if (header === HUB_TOKEN || query === HUB_TOKEN) return next();
    res.status(401).json({ ok: false, error: '인증 토큰이 필요합니다' });
  });

  const backup = new CueSheetBackup(DATA_DIR);
  const store = new CueSheetStore(backup);
  const clients = new ClientRegistry();
  const watcher = new WatcherLink(DATA_DIR, process.env.SMARTQ_WATCHER_URL);
  const engine = new HubEngine(
    clients,
    store,
    PORT,
    new SuggestionBoard(readSuggestionTtlSec(process.env.SMARTQ_SUGGESTION_TTL_SEC)),
    (cueNumber) => watcher.pushCue(cueNumber),
  );
  const mediaDir = process.env.SMARTQ_MEDIA_DIR || path.join(DATA_DIR, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const aiKey = loadAiApiKey(DATA_DIR);
  if (aiKey.configured) {
    console.log(`[SmartQ] OpenAI 키 로드됨 (출처: ${aiKey.source})`);
  }

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'smartq-hub', port: PORT });
  });

  app.use('/media', express.static(mediaDir));

  app.get('/stage-display', (req, res) => {
    const ui =
      process.env.SMARTQ_HUB_UI_URL ||
      (fs.existsSync(path.join(ROOT, 'dist-hub/index.html'))
        ? ''
        : 'http://127.0.0.1:5173');
    if (ui) {
      res.redirect(`${ui.replace(/\/$/, '')}/#/stage`);
      return;
    }
    res.redirect('/#/stage');
  });

  const hubDist = path.join(ROOT, 'dist-hub');
  if (fs.existsSync(hubDist)) {
    app.use(express.static(hubDist));
  }

  app.use(
    '/api',
    createApiRouter(engine, store, watcher, {
      dataDir: DATA_DIR,
      mediaDir,
      publicBaseUrl: process.env.SMARTQ_PUBLIC_BASE_URL,
    }),
  );

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket: WebSocket) => {
    socket.on('message', (data) => {
      try {
        const raw = typeof data === 'string' ? data : data.toString('utf8');
        const msg = parseProtocolMessage(raw);
        handleWsMessage(socket, msg, clients, engine);
      } catch (err) {
        const errorMsg: ProtocolMessage = {
          type: 'ERROR',
          msgId: createMsgId('err'),
          sentAt: Date.now(),
          code: 'BAD_MESSAGE',
          message: err instanceof Error ? err.message : String(err),
        };
        socket.send(JSON.stringify(errorMsg));
      }
    });

    socket.on('close', () => {
      clients.removeSocket(socket);
    });
  });

  engine.start();

  await new Promise<void>((resolve, reject) => {
    server.listen(PORT, HOST, () => resolve());
    server.on('error', reject);
  });

  console.log(`[SmartQ] 허브 서버 시작 http://${HOST}:${PORT}`);
  console.log(`[SmartQ] WebSocket ws://${HOST}:${PORT}/ws`);
  console.log(`[SmartQ] 데이터 ${backup.getDataFilePath()}`);
  console.log(`[SmartQ] 루트 ${ROOT}`);

  return {
    port: PORT,
    host: HOST,
    dataDir: DATA_DIR,
    close: () =>
      new Promise<void>((resolve) => {
        engine.stop();
        watcher.stop();
        wss.close();
        server.close(() => resolve());
      }),
  };
}

function handleWsMessage(
  socket: WebSocket,
  msg: ProtocolMessage,
  clients: ClientRegistry,
  engine: HubEngine,
): void {
  switch (msg.type) {
    case 'REGISTER': {
      const info = clients.register(socket, msg);
      const hubTimeMs = hubNow();
      socket.send(
        JSON.stringify({
          type: 'TIME_SYNC_RES',
          msgId: createMsgId('ts'),
          sentAt: Date.now(),
          clientId: info.clientId,
          hubTimeMs,
          clientTimeMs: msg.sentAt,
          clockOffsetMs: hubTimeMs - msg.sentAt,
        } satisfies ProtocolMessage),
      );
      clients.sendSong(socket);
      break;
    }
    case 'HEARTBEAT':
      clients.heartbeat(msg.clientId);
      break;
    case 'TIME_SYNC_REQ': {
      const res = clients.handleTimeSync(msg);
      socket.send(JSON.stringify(res));
      break;
    }
    case 'SONG_MAP':
    case 'SONG_STATE':
      clients.relaySong(socket, msg);
      break;
    case 'ACK':
      engine.handleAck(msg);
      break;
    default: {
      const errorMsg: ProtocolMessage = {
        type: 'ERROR',
        msgId: createMsgId('err'),
        sentAt: Date.now(),
        code: 'UNSUPPORTED',
        message: `서버가 수신하지 않는 타입: ${msg.type}`,
      };
      socket.send(JSON.stringify(errorMsg));
    }
  }
}

/** CLI로 직접 실행된 경우에만 바로 기동 */
const isDirectRun =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(__filename).href;

if (isDirectRun) {
  startHubServer().catch((err) => {
    console.error('[SmartQ] 서버 기동 실패', err);
    process.exit(1);
  });

  const shutdown = () => {
    console.log('[SmartQ] 종료 중...');
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
