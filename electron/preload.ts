/**
 * 렌더러에 최소한의 브릿지만 노출 (보안: nodeIntegration 끔)
 */

import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('smartq', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
});
