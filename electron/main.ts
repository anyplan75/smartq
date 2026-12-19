/**
 * SmartQ Electron 메인 프로세스 (맥 중앙 허브 셸)
 * 개발 시 Vite UI + 로컬 허브 서버(8080)에 연결합니다.
 */

import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    title: 'SmartQ Hub',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const uiUrl =
    process.env.SMARTQ_HUB_UI_URL ||
    (app.isPackaged
      ? `file://${path.join(__dirname, '../dist-hub/index.html')}`
      : 'http://127.0.0.1:5173');

  void win.loadURL(uiUrl);
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
