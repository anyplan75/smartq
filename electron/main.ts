/**
 * SmartQ Electron 메인 프로세스
 * - 패키지 앱: 내장 허브 서버(43600) 기동 후 제어기 UI 로드
 * - 제어기 창 + 외부 모니터 전체화면 미디어 출력 창
 */

import {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  type Display,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;
let outputWindow: BrowserWindow | null = null;
let hubClose: (() => Promise<void>) | null = null;
let hubPort = Number(process.env.SMARTQ_PORT || 43600);

function projectRoot(): string {
  if (process.env.SMARTQ_ROOT) return process.env.SMARTQ_ROOT;
  if (app.isPackaged) {
    // asarUnpack 된 dist-server / dist-hub 우선
    const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked');
    if (fs.existsSync(path.join(unpacked, 'dist-server', 'server', 'index.js'))) {
      return unpacked;
    }
    return app.getAppPath();
  }
  return path.resolve(__dirname, '..');
}

function uiBase(): string {
  // 패키지·프로덕션: 서버가 dist-hub 정적 제공 → 같은 오리진으로 /api 사용
  if (app.isPackaged || process.env.SMARTQ_USE_EMBEDDED_SERVER === '1') {
    return `http://127.0.0.1:${hubPort}`;
  }
  return (
    process.env.SMARTQ_HUB_UI_URL ||
    'http://127.0.0.1:43630'
  );
}

async function startEmbeddedHub(): Promise<void> {
  const root = projectRoot();
  process.env.SMARTQ_ROOT = root;
  process.env.SMARTQ_PORT = String(hubPort);
  process.env.SMARTQ_HOST = process.env.SMARTQ_HOST || '0.0.0.0';
  process.env.SMARTQ_DATA_DIR =
    process.env.SMARTQ_DATA_DIR ||
    path.join(app.getPath('userData'), 'data');

  const serverEntry = app.isPackaged
    ? path.join(root, 'dist-server', 'server', 'index.js')
    : path.join(root, 'dist-server', 'server', 'index.js');

  const mod = (await import(pathToFileURL(serverEntry).href)) as {
    startHubServer: () => Promise<{
      port: number;
      close: () => Promise<void>;
    }>;
  };
  const handle = await mod.startHubServer();
  hubPort = handle.port;
  hubClose = handle.close;
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'SmartQ Hub',
    backgroundColor: '#0B0D10',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  void mainWindow.loadURL(uiBase());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function openOutputOnDisplay(displayId: number): void {
  const displays = screen.getAllDisplays();
  const target: Display | undefined =
    displays.find((d) => d.id === displayId) ?? displays[displays.length - 1];
  if (!target) return;

  if (outputWindow && !outputWindow.isDestroyed()) {
    outputWindow.setBounds(target.bounds);
    outputWindow.setFullScreen(true);
    return;
  }

  outputWindow = new BrowserWindow({
    x: target.bounds.x,
    y: target.bounds.y,
    width: target.bounds.width,
    height: target.bounds.height,
    fullscreen: true,
    frame: false,
    title: 'SmartQ Output',
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  const base = uiBase();
  const finalUrl = `${base.replace(/\/$/, '')}/#/output`;
  void outputWindow.loadURL(finalUrl);
  outputWindow.on('closed', () => {
    outputWindow = null;
  });
}

app.whenReady().then(async () => {
  const needServer = app.isPackaged || process.env.SMARTQ_USE_EMBEDDED_SERVER === '1';
  if (needServer) {
    try {
      await startEmbeddedHub();
    } catch (err) {
      console.error('[SmartQ] 내장 허브 기동 실패', err);
    }
  }

  createMainWindow();

  ipcMain.handle('smartq:listDisplays', () => {
    return screen.getAllDisplays().map((d) => ({
      id: d.id,
      label: d.label || `Display ${d.id}`,
      bounds: d.bounds,
    }));
  });

  ipcMain.handle('smartq:openOutputWindow', (_e, displayId: number) => {
    openOutputOnDisplay(Number(displayId));
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  void hubClose?.();
});
