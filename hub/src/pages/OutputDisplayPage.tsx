/**
 * Electron 외부 모니터용 미디어·자막 출력
 * - 다음 큐 미디어 프리로드
 * - GO(lastGoAt 변경) 시 즉시 재생
 * - 오디오 페이드
 */

import { useEffect, useRef, useState } from 'react';
import type { Cue } from '../../../shared/types';
import { useHubConnection } from '../hooks/useHubConnection';

function mediaUrl(cue: Cue | null): string | null {
  const p = cue?.payload?.mediaPath;
  if (typeof p !== 'string' || !p) return null;
  if (p.startsWith('http') || p.startsWith('blob:') || p.startsWith('/')) return p;
  return `/media/${p.replace(/^\.?\/?/, '')}`;
}

function topCues(status: import('../../../shared/types').HubStatus | null): Cue[] {
  return (status?.cueSheet.cues ?? [])
    .filter((c) => !c.parentId)
    .sort((a, b) => a.order - b.order);
}

export function OutputDisplayPage() {
  const { status } = useHubConnection();
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const preloadRef = useRef<HTMLVideoElement>(null);
  const [subtitle, setSubtitle] = useState('');
  const [fadeSec, setFadeSec] = useState(0.5);
  const lastGo = useRef<number | null>(null);

  useEffect(() => {
    if (!status?.lastGoAt) return;
    if (lastGo.current === status.lastGoAt) return;
    lastGo.current = status.lastGoAt;

    const tops = topCues(status);
    const curIdx = tops.findIndex((c) => c.id === status.cueSheet.currentCueId);
    const played = curIdx > 0 ? tops[curIdx - 1] : tops[0];
    if (!played) return;
    void playCue(played, videoRef.current, audioRef.current, setSubtitle, setFadeSec);
    preloadCue(preloadRef.current, tops[curIdx] ?? null);
  }, [status?.lastGoAt, status?.cueSheet.currentCueId, status?.cueSheet.version]);

  useEffect(() => {
    if (!status) return;
    const tops = topCues(status);
    const cur = tops.find((c) => c.id === status.cueSheet.currentCueId) ?? null;
    preloadCue(preloadRef.current, cur);
  }, [status?.cueSheet.currentCueId, status?.cueSheet.version]);

  return (
    <div className="output-root">
      <video ref={videoRef} className="output-video" playsInline />
      <audio ref={audioRef} />
      <video ref={preloadRef} className="output-preload" muted playsInline />
      {subtitle && (
        <div className="output-subtitle" style={{ transition: `opacity ${fadeSec}s` }}>
          {subtitle}
        </div>
      )}
      {!status && <p className="output-wait">허브 대기…</p>}
    </div>
  );
}

async function playCue(
  cue: Cue,
  v: HTMLVideoElement | null,
  a: HTMLAudioElement | null,
  setSubtitle: (s: string) => void,
  setFadeSec: (n: number) => void,
): Promise<void> {
  setFadeSec(cue.fadeSec || 0.5);
  const url = mediaUrl(cue);
  const sub =
    typeof cue.payload?.subtitleText === 'string'
      ? cue.payload.subtitleText
      : typeof cue.payload?.text === 'string'
        ? String(cue.payload.text)
        : '';
  setSubtitle(sub);
  if (!url) {
    if (v) {
      v.removeAttribute('src');
      v.load();
    }
    return;
  }

  const type = String(cue.payload?.mediaType || '');
  const isAudio = type === 'audio' || /\.(mp3|wav|aac|m4a)$/i.test(url);
  const deviceId = cue.payload?.audioDeviceId;

  if (isAudio && a) {
    a.src = url;
    a.volume = 0;
    await a.play().catch(() => undefined);
    fadeAudio(a, 0, 1, (cue.fadeSec || 0.5) * 1000);
    if (v) {
      v.pause();
      v.removeAttribute('src');
    }
    if (typeof deviceId === 'string' && deviceId) {
      await setSink(a, deviceId);
    }
  } else if (v) {
    v.src = url;
    v.volume = 0;
    await v.play().catch(() => undefined);
    fadeAudio(v, 0, 1, (cue.fadeSec || 0.5) * 1000);
    if (typeof deviceId === 'string' && deviceId) {
      await setSink(v, deviceId);
    }
  }
}

async function setSink(el: HTMLMediaElement, deviceId: string): Promise<void> {
  const anyEl = el as HTMLMediaElement & {
    setSinkId?: (id: string) => Promise<void>;
  };
  if (typeof anyEl.setSinkId === 'function') {
    try {
      await anyEl.setSinkId(deviceId);
    } catch {
      /* 미지원/권한 */
    }
  }
}

function preloadCue(el: HTMLVideoElement | null, cue: Cue | null): void {
  if (!el) return;
  const url = mediaUrl(cue);
  if (!url) {
    el.removeAttribute('src');
    return;
  }
  if (el.dataset.url === url) return;
  el.dataset.url = url;
  el.src = url;
  el.preload = 'auto';
  el.load();
}

function fadeAudio(el: HTMLMediaElement, from: number, to: number, ms: number): void {
  const steps = 20;
  const dt = Math.max(16, ms / steps);
  let i = 0;
  el.volume = from;
  const timer = setInterval(() => {
    i += 1;
    const t = Math.min(1, i / steps);
    el.volume = from + (to - from) * t;
    if (t >= 1) clearInterval(timer);
  }, dt);
}
