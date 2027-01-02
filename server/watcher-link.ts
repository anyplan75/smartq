/**
 * 스마트 워쳐 허브에 "방금 GO 한 큐 번호"를 알려 주는 연결
 * - 보내고 기다리지 않습니다. 워쳐가 꺼져 있거나 느려도 GO에는 영향이 없습니다.
 * - 주소는 dataDir/watcher.json 에 저장합니다(기본 꺼짐). 비밀 값은 없습니다.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { WatcherLinkStatus } from '../shared/types.js';

const CONFIG_FILE = 'watcher.json';
const TIMEOUT_MS = 1500;
/** 실패하면 이만큼 기다렸다가 다시 보냅니다. 그사이 새 큐가 나가면 그만둡니다. */
const RETRY_DELAYS_MS = [0, 1000, 3000];

/** 주소에서 서버 부분만 남깁니다. 빈 값은 꺼짐입니다. */
export function normalizeWatcherUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch {
    throw new Error('주소 형식이 올바르지 않습니다. 예: http://192.168.0.10:43500');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('주소는 http:// 또는 https:// 로 시작해야 합니다');
  }
  return url.origin;
}

export class WatcherLink {
  private url = '';
  private cueNumber: string | null = null;
  private delivery: WatcherLinkStatus['delivery'] = 'none';
  private inFlight: AbortController | null = null;
  private readonly configPath: string;

  constructor(dataDir: string, envUrl = '') {
    this.configPath = path.join(dataDir, CONFIG_FILE);
    try {
      this.url = normalizeWatcherUrl(this.readSavedUrl() ?? envUrl);
    } catch (err) {
      console.warn(`[SmartQ] 스마트 워쳐 주소를 쓸 수 없어 끕니다: ${(err as Error).message}`);
    }
  }

  setUrl(raw: string): void {
    const url = normalizeWatcherUrl(raw);
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    fs.writeFileSync(this.configPath, `${JSON.stringify({ url }, null, 2)}\n`, 'utf8');
    this.url = url;
    this.delivery = 'none';
    this.inFlight?.abort();
    if (this.cueNumber !== null) this.pushCue(this.cueNumber);
  }

  /** 큐 번호를 보냅니다. 예외를 던지지 않고 바로 돌아옵니다. */
  pushCue(cueNumber: string): void {
    this.cueNumber = cueNumber;
    this.inFlight?.abort();
    if (!this.url) return;
    const controller = new AbortController();
    this.inFlight = controller;
    this.delivery = 'sending';
    void this.deliver(this.url, cueNumber, controller.signal);
  }

  stop(): void {
    this.inFlight?.abort();
  }

  async status(): Promise<WatcherLinkStatus> {
    return {
      url: this.url,
      reachable: this.url ? await this.isWatcher(this.url) : false,
      cueNumber: this.cueNumber,
      delivery: this.delivery,
    };
  }

  private async deliver(url: string, cueNumber: string, signal: AbortSignal): Promise<void> {
    for (const delay of RETRY_DELAYS_MS) {
      if (delay > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, delay).unref();
        });
      }
      if (signal.aborted) return;
      try {
        const res = await fetch(`${url}/context`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cue_number: cueNumber }),
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
        });
        await res.body?.cancel();
        if (signal.aborted) return;
        if (res.ok) {
          this.delivery = 'ok';
          return;
        }
      } catch {
        if (signal.aborted) return;
      }
      this.delivery = 'failed';
    }
    console.warn(`[SmartQ] 스마트 워쳐에 큐 번호 ${cueNumber} 전달 실패 (GO에는 영향 없음)`);
  }

  /** 주소를 잘못 넣은 경우를 알려 주려고, 상대가 정말 워쳐 허브인지 확인합니다. */
  private async isWatcher(url: string): Promise<boolean> {
    try {
      const res = await fetch(`${url}/health`, {
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = (await res.json()) as Record<string, unknown> | null;
      return res.ok && Array.isArray(body?.sensors);
    } catch {
      return false;
    }
  }

  private readSavedUrl(): string | null {
    try {
      const saved = JSON.parse(fs.readFileSync(this.configPath, 'utf8')) as { url?: unknown };
      return typeof saved.url === 'string' ? saved.url : null;
    } catch {
      return null;
    }
  }
}
