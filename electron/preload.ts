/**
 * 렌더러 브릿지: 모니터 목록·출력창 열기
 */

import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('smartq', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  listDisplays: () => ipcRenderer.invoke('smartq:listDisplays'),
  openOutputWindow: (displayId: number) =>
    ipcRenderer.invoke('smartq:openOutputWindow', displayId),
});
