/**
 * 허브 상태 폴링 + 끊김 시 1초 간격 재연결, 재연결 즉시 완전 동기화
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { HubStatus } from '../../../shared/types';
import { fetchStatus } from '../api';

const POLL_MS = 500;
const RETRY_MS = 1000;

export function useHubConnection() {
  const [status, setStatus] = useState<HubStatus | null>(null);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncGen, setSyncGen] = useState(0);
  const wasOffline = useRef(false);

  const syncFull = useCallback(async () => {
    const s = await fetchStatus();
    setStatus(s);
    setOnline(true);
    setError(null);
    if (wasOffline.current) {
      wasOffline.current = false;
      setSyncGen((g) => g + 1);
    }
    return s;
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const loop = async () => {
      try {
        await syncFull();
        if (!alive) return;
        timer = setTimeout(loop, POLL_MS);
      } catch (err) {
        if (!alive) return;
        wasOffline.current = true;
        setOnline(false);
        setError(err instanceof Error ? err.message : String(err));
        // 끊김 시 1초마다 재시도 → 성공 시 syncFull이 완전 동기화
        timer = setTimeout(loop, RETRY_MS);
      }
    };

    void loop();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [syncFull]);

  const applyStatus = useCallback((s: HubStatus) => {
    setStatus(s);
    setOnline(true);
    setError(null);
  }, []);

  return { status, online, error, syncGen, syncFull, applyStatus, setStatus };
}
