import type { Cue, HubStatus, ShowMode, WatcherLinkStatus } from '../../shared/types';

const token = import.meta.env.VITE_SMARTQ_HUB_TOKEN as string | undefined;

function headers(): HeadersInit {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h['x-smartq-token'] = token;
  return h;
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text();
    let msg = text || res.statusText;
    try {
      const j = JSON.parse(text) as { error?: string };
      if (j.error) msg = j.error;
    } catch {
      /* plain text */
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function fetchStatus(): Promise<HubStatus> {
  return parse<HubStatus>(await fetch('/api/status', { headers: headers() }));
}

export async function postGo(cueId?: string): Promise<{ ok: boolean; goLockSec: number }> {
  return parse(
    await fetch('/api/go', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(cueId ? { cueId } : {}),
    }),
  );
}

export async function postDismissSuggestion(id: string): Promise<HubStatus> {
  return parse(
    await fetch(`/api/suggestions/${encodeURIComponent(id)}/dismiss`, {
      method: 'POST',
      headers: headers(),
    }),
  );
}

export async function fetchWatcher(): Promise<WatcherLinkStatus> {
  return parse(await fetch('/api/watcher', { headers: headers() }));
}

export async function putWatcher(url: string): Promise<WatcherLinkStatus> {
  return parse(
    await fetch('/api/watcher', {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ url }),
    }),
  );
}

export async function postPrev(): Promise<unknown> {
  return parse(await fetch('/api/prev', { method: 'POST', headers: headers() }));
}

export async function postPanic(reason = 'hub-ui'): Promise<unknown> {
  return parse(
    await fetch('/api/panic', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ reason }),
    }),
  );
}

export async function postGoto(cueId: string): Promise<unknown> {
  return parse(
    await fetch(`/api/goto/${encodeURIComponent(cueId)}`, {
      method: 'POST',
      headers: headers(),
    }),
  );
}

export async function postUndo(): Promise<HubStatus> {
  return parse(await fetch('/api/undo', { method: 'POST', headers: headers() }));
}

export async function postMode(mode: ShowMode): Promise<HubStatus> {
  return parse(
    await fetch('/api/mode', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ mode }),
    }),
  );
}

export async function postOffset(minutes: -5 | -1 | 1 | 5): Promise<HubStatus> {
  return parse(
    await fetch('/api/offset', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ minutes }),
    }),
  );
}

export async function postAutoFollow(paused: boolean): Promise<HubStatus> {
  return parse(
    await fetch('/api/auto-follow', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ paused }),
    }),
  );
}

export async function postGoLockSec(goLockSec: number): Promise<HubStatus> {
  return parse(
    await fetch('/api/settings', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ goLockSec }),
    }),
  );
}

export async function postSkip(cueId: string, skipped = true): Promise<HubStatus> {
  return parse(
    await fetch(`/api/skip/${encodeURIComponent(cueId)}`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ skipped }),
    }),
  );
}

export async function postReorder(orderedIds: string[]): Promise<HubStatus> {
  return parse(
    await fetch('/api/reorder', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ orderedIds }),
    }),
  );
}

export async function postAddCue(partial?: Partial<Cue>): Promise<HubStatus> {
  return parse(
    await fetch('/api/cues', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(partial ?? {}),
    }),
  );
}

export async function putCue(cue: Cue): Promise<HubStatus> {
  return parse(
    await fetch(`/api/cues/${encodeURIComponent(cue.id)}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify(cue),
    }),
  );
}

export async function deleteCue(cueId: string): Promise<HubStatus> {
  return parse(
    await fetch(`/api/cues/${encodeURIComponent(cueId)}`, {
      method: 'DELETE',
      headers: headers(),
    }),
  );
}

export async function postSplit(cueId: string): Promise<HubStatus> {
  return parse(
    await fetch(`/api/cues/${encodeURIComponent(cueId)}/split`, {
      method: 'POST',
      headers: headers(),
    }),
  );
}

export async function postMerge(cueIdA: string, cueIdB: string): Promise<HubStatus> {
  return parse(
    await fetch('/api/cues/merge', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ cueIdA, cueIdB }),
    }),
  );
}

export async function postJump(cueId: string): Promise<HubStatus> {
  return parse(
    await fetch(`/api/jump/${encodeURIComponent(cueId)}`, {
      method: 'POST',
      headers: headers(),
    }),
  );
}

export async function postStageBanner(
  text: string,
  level: 'info' | 'warn' | 'urgent' = 'urgent',
): Promise<HubStatus> {
  return parse(
    await fetch('/api/stage-banner', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ text, level }),
    }),
  );
}

export async function postMediaValidate(
  monitors: Array<{ displayId: number; role: string }> = [],
): Promise<{ ok: boolean; issues: Array<{ level: string; message: string; cueId: string }> }> {
  return parse(
    await fetch('/api/media/validate', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ monitors }),
    }),
  );
}

export interface MediaFileInfo {
  name: string;
  size: number;
  mtimeMs?: number;
  mediaType: 'video' | 'audio' | 'image' | 'none';
}

export async function fetchMediaList(): Promise<{ ok: boolean; files: MediaFileInfo[] }> {
  return parse(await fetch('/api/media', { headers: headers() }));
}

export async function uploadMediaFile(file: File): Promise<{ ok: boolean; file: MediaFileInfo }> {
  const fd = new FormData();
  fd.append('file', file);
  const h: Record<string, string> = {};
  if (token) h['x-smartq-token'] = token;
  return parse(await fetch('/api/media/upload', { method: 'POST', headers: h, body: fd }));
}

export async function deleteMediaFile(name: string): Promise<{ ok: boolean; name: string }> {
  return parse(
    await fetch(`/api/media/${encodeURIComponent(name)}`, {
      method: 'DELETE',
      headers: headers(),
    }),
  );
}

export async function postImportPreview(file: File): Promise<{
  ok: boolean;
  method: string;
  previewSheet: import('../../shared/types').CueSheet;
  error?: string;
}> {
  const fd = new FormData();
  fd.append('file', file);
  const h: Record<string, string> = {};
  if (token) h['x-smartq-token'] = token;
  const res = await fetch('/api/import/preview', { method: 'POST', headers: h, body: fd });
  return parse(res);
}

export async function postImportApply(
  previewSheet: import('../../shared/types').CueSheet,
): Promise<HubStatus> {
  return parse(
    await fetch('/api/import/apply', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ previewSheet }),
    }),
  );
}

export async function fetchStageQr(base?: string): Promise<{
  ok: boolean;
  url: string;
  dataUrl: string;
}> {
  const q = base ? `?base=${encodeURIComponent(base)}` : '';
  return parse(await fetch(`/api/stage-qr${q}`, { headers: headers() }));
}

export async function fetchAiKeyStatus(): Promise<{
  ok: boolean;
  configured: boolean;
  provider: string;
  hint?: string;
}> {
  return parse(await fetch('/api/ai-key', { headers: headers() }));
}

/** OpenAI 키 저장·삭제. 서버는 키 문자열을 응답하지 않음. */
export async function putAiKey(apiKey: string): Promise<{
  ok: boolean;
  configured: boolean;
  message?: string;
}> {
  return parse(
    await fetch('/api/ai-key', {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ apiKey }),
    }),
  );
}
