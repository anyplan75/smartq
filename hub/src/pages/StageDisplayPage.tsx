/**
 * /stage-display — 사회자·무대용 전체화면
 * 현재/다음 순서, 대형 남은시간, 긴급 배너
 */

import { useEffect, useMemo, useState } from 'react';
import { formatMMSS, PART_LABEL } from '../format';
import { useHubConnection } from '../hooks/useHubConnection';

export function StageDisplayPage() {
  const { status, online, error } = useHubConnection();
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  const tops = useMemo(
    () =>
      (status?.cueSheet.cues ?? [])
        .filter((c) => !c.parentId)
        .sort((a, b) => a.order - b.order),
    [status?.cueSheet.cues],
  );

  const current = tops.find((c) => c.id === status?.cueSheet.currentCueId) ?? null;
  const next =
    tops.find(
      (c) =>
        current &&
        c.order > current.order &&
        !c.skipped,
    ) ?? null;

  let remain = 0;
  if (current && status) {
    if (status.currentCueStartedAt) {
      const elapsed = (nowMs - status.currentCueStartedAt) / 1000;
      remain = Math.max(0, current.durationSec - elapsed);
    } else {
      remain = current.durationSec;
    }
  }

  if (!status) {
    return (
      <div className="stage-root">
        <p className="stage-wait">{error ?? '허브 연결 중…'}</p>
      </div>
    );
  }

  return (
    <div className={`stage-root ${online ? '' : 'dim'}`}>
      {status.stageBanner?.text && (
        <div className={`stage-banner ${status.stageBanner.level}`}>
          {status.stageBanner.text}
        </div>
      )}

      <header className="stage-head">
        <span className="brand-mark">SmartQ</span>
        <span className="stage-mode">
          {status.settings.showMode === 'LIVE' ? 'LIVE' : '리허설'}
        </span>
      </header>

      <div className="stage-timer mono">{formatMMSS(remain)}</div>
      <p className="stage-timer-label">현재 큐 남은 시간</p>

      <div className="stage-cues">
        <div className="stage-card current">
          <span className="label">현재</span>
          <strong>{current?.memo ?? '—'}</strong>
          <span className="meta">
            {current
              ? `${PART_LABEL[current.part]} · #${current.order}`
              : ''}
          </span>
        </div>
        <div className="stage-card next">
          <span className="label">다음</span>
          <strong>{next?.memo ?? '—'}</strong>
          <span className="meta">
            {next ? `${PART_LABEL[next.part]} · #${next.order}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
