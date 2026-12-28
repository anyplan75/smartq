import { useEffect, useRef, useState } from 'react';
import type { HubStatus } from '../../../shared/types';
import { SuggestionCard } from './SuggestionCard';

interface Props {
  status: HubStatus;
  busy: boolean;
  /** 허브와 끊기면 화면의 상태가 옛것이라 제안을 숨깁니다 */
  showSuggestion: boolean;
  onDismissSuggestion: (id: string) => void;
  goLocked: boolean;
  lockRemainMs: number;
  onGo: () => void;
  onUndo: () => void;
  onToggleAuto: () => void;
  onPanic: () => void;
  onGoLockSec: (sec: number) => void;
}

export function TransportBar({
  status,
  busy,
  showSuggestion,
  onDismissSuggestion,
  goLocked,
  lockRemainMs,
  onGo,
  onUndo,
  onToggleAuto,
  onPanic,
  onGoLockSec,
}: Props) {
  const [panicArmed, setPanicArmed] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStart = useRef(0);
  const paused = status.settings.autoFollowPaused;
  const finished = status.nextGoCueId === null && status.cueSheet.cues.length > 0;

  useEffect(() => {
    if (!panicArmed) return;
    const t = setTimeout(() => setPanicArmed(false), 3000);
    return () => clearTimeout(t);
  }, [panicArmed]);

  const clearHold = () => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };

  const startHold = () => {
    holdStart.current = Date.now();
    clearHold();
    holdTimer.current = setTimeout(() => {
      onPanic();
      setPanicArmed(false);
    }, 800);
  };

  const endHold = () => {
    const held = Date.now() - holdStart.current;
    clearHold();
    if (held < 800) {
      // 짧게 누르면 2회 확인 모드
      if (panicArmed) {
        onPanic();
        setPanicArmed(false);
      } else {
        setPanicArmed(true);
      }
    }
  };

  return (
    <footer className="transport-bar">
      {showSuggestion && <SuggestionCard status={status} onDismiss={onDismissSuggestion} />}
      <div className="transport-left">
        <button
          type="button"
          className="undo-btn"
          disabled={busy || !status.canUndo}
          onClick={onUndo}
        >
          UNDO
        </button>
        <button
          type="button"
          className={paused ? 'auto-btn paused' : 'auto-btn'}
          disabled={busy}
          onClick={onToggleAuto}
        >
          {paused ? '자동진행 일시정지됨 · 수동' : '자동진행 ON'}
        </button>
        <label className="lock-sec" title="GO 뒤 이 시간 동안 모든 기기의 GO를 받지 않습니다">
          GO잠금
          <input
            type="range"
            min={0.5}
            max={3}
            step={0.1}
            value={status.settings.goLockSec}
            disabled={busy}
            onChange={(e) => onGoLockSec(Number(e.target.value))}
          />
          <span className="mono">{status.settings.goLockSec.toFixed(1)}s</span>
        </label>
      </div>

      <button
        type="button"
        className="go-btn"
        disabled={busy || goLocked || status.nextGoCueId === null}
        onClick={onGo}
      >
        {goLocked
          ? `GO ${(lockRemainMs / 1000).toFixed(1)}s`
          : finished
            ? '끝'
            : 'GO'}
        {finished && <span className="go-note">다시 보내려면 큐 선택</span>}
      </button>

      <div className="panic-zone">
        <button
          type="button"
          className={`panic-btn ${panicArmed ? 'armed' : ''}`}
          disabled={busy}
          onPointerDown={startHold}
          onPointerUp={endHold}
          onPointerLeave={clearHold}
          onPointerCancel={clearHold}
        >
          {panicArmed ? '한 번 더 / 길게' : 'PANIC'}
        </button>
        <span className="panic-hint">0.8초 길게 또는 두 번</span>
      </div>
    </footer>
  );
}
