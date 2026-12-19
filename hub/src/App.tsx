import { useCallback, useEffect, useState } from 'react';
import type { Cue, ShowMode } from '../../shared/types';
import {
  deleteCue,
  postAddCue,
  postAutoFollow,
  postGo,
  postGoLockSec,
  postGoto,
  postMerge,
  postMode,
  postOffset,
  postPanic,
  postReorder,
  postSkip,
  postSplit,
  postUndo,
  putCue,
} from './api';
import { ControlBar } from './components/ControlBar';
import { CueSheetPanel } from './components/CueSheetPanel';
import { TransportBar } from './components/TransportBar';
import { useHubConnection } from './hooks/useHubConnection';

export function App() {
  const { status, online, error, syncGen, syncFull, applyStatus } =
    useHubConnection();
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [goLockedUntil, setGoLockedUntil] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  // 재연결 후 완전 동기화 알림
  useEffect(() => {
    if (syncGen > 0) {
      setToast('허브 상태 동기화 완료');
      const t = setTimeout(() => setToast(null), 2000);
      return () => clearTimeout(t);
    }
  }, [syncGen]);

  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      setBusy(true);
      try {
        const result = await fn();
        if (result && typeof result === 'object' && 'cueSheet' in (result as object)) {
          applyStatus(result as import('../../shared/types').HubStatus);
        } else {
          await syncFull();
        }
      } catch (err) {
        setToast(err instanceof Error ? err.message : String(err));
        setTimeout(() => setToast(null), 3500);
      } finally {
        setBusy(false);
      }
    },
    [applyStatus, syncFull],
  );

  const handleGo = () =>
    void run(async () => {
      const res = await postGo();
      const lockMs = (res.goLockSec ?? 1.5) * 1000;
      setGoLockedUntil(Date.now() + lockMs);
      return syncFull();
    });

  const goLocked = Date.now() < goLockedUntil;
  const lockRemainMs = Math.max(0, goLockedUntil - nowMs);

  if (!status) {
    return (
      <div className="shell boot">
        <h1 className="brand-mark">SmartQ</h1>
        <p className="boot-msg">
          {error
            ? `허브 연결 재시도 중… (${error})`
            : '허브에 연결하는 중…'}
        </p>
        <p className="boot-sub">끊기면 1초마다 자동 재연결합니다</p>
      </div>
    );
  }

  return (
    <div className={`shell ${online ? '' : 'offline'}`}>
      <ControlBar
        status={status}
        nowMs={status.hubTimeMs + (nowMs - status.hubTimeMs)}
        busy={busy}
        onOffset={(m) => void run(() => postOffset(m))}
        onMode={(mode: ShowMode) => void run(() => postMode(mode))}
      />

      {!online && (
        <div className="offline-banner">연결 끊김 — 1초 간격으로 재연결 중</div>
      )}
      {toast && <div className="toast">{toast}</div>}

      <main className="main">
        <CueSheetPanel
          status={status}
          busy={busy || !online}
          onGoto={(id) => void run(() => postGoto(id))}
          onSkip={(id, skipped) => void run(() => postSkip(id, skipped))}
          onReorder={(ids) => void run(() => postReorder(ids))}
          onAdd={() => void run(() => postAddCue())}
          onEdit={(cue: Cue) => void run(() => putCue(cue))}
          onDelete={(id) => void run(() => deleteCue(id))}
          onSplit={(id) => void run(() => postSplit(id))}
          onMerge={(a, b) => void run(() => postMerge(a, b))}
        />
      </main>

      <TransportBar
        status={status}
        busy={busy || !online}
        goLocked={goLocked}
        lockRemainMs={lockRemainMs}
        onGo={handleGo}
        onUndo={() => void run(() => postUndo())}
        onToggleAuto={() =>
          void run(() => postAutoFollow(!status.settings.autoFollowPaused))
        }
        onPanic={() => void run(() => postPanic('controller'))}
        onGoLockSec={(sec) => void run(() => postGoLockSec(sec))}
      />
    </div>
  );
}
