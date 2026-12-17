/**
 * SmartQ Electron 메인 프로세스
 * - 제어기 창 + 외부 모니터 전체화면 미디어 출력 창
 */

import {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  type Display,
} from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;
let outputWindow: BrowserWindow | null = null;

function uiBase(): string {
  return (
    process.env.SMARTQ_HUB_UI_URL ||
    (app.isPackaged
      ? `file://${path.join(__dirname, '../dist-hub/index.html')}`
      : 'http://127.0.0.1:5173')
  );
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'SmartQ Hub',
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
  const url = base.includes('#') ? `${base}` : `${base}/#/output`;
  // file:// 또는 http 모두 해시 라우트
  const finalUrl = base.startsWith('file:')
    ? `${base}#/output`
    : url.includes('#/output')
      ? url
      : `${base.replace(/\/$/, '')}/#/output`;
  void outputWindow.loadURL(finalUrl);
  outputWindow.on('closed', () => {
    outputWindow = null;
  });
}

app.whenReady().then(() => {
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
