import { formatMMSS, PART_LABEL } from '../format';
import { useProto } from '../state';

/** 사회자·무대용 — 초대형 카운트다운, 긴급 배너, 다음 순서 */
export function StageTimerView() {
  const p = useProto();
  const { state } = p;
  const live = state.showMode === 'LIVE';
  const urgent = state.stageBanner?.level === 'urgent' && !!state.stageBanner.text;

  return (
    <div
      className={`stage-shell ${state.panicActive ? 'panic' : ''} ${
        urgent ? 'has-banner' : ''
      }`}
    >
      {(state.stageBanner?.text || state.panicActive) && (
        <div
          className={`stage-banner ${
            state.panicActive ? 'urgent' : state.stageBanner?.level
          }`}
        >
          {state.panicActive
            ? '긴급 정지 · 안전 상태'
            : state.stageBanner?.text}
        </div>
      )}

      <header className="stage-head">
        <span className="brand">SmartQ</span>
        <span className={`mode-tag ${live ? 'live' : ''}`}>
          {live ? 'LIVE' : '리허설'}
        </span>
      </header>

      <div className="stage-timer mono" aria-live="polite">
        {formatMMSS(p.remainSec)}
      </div>
      <p className="stage-timer-label">현재 큐 남은 시간</p>

      <div className="stage-cues">
        <div className="stage-card current">
          <span className="label">현재</span>
          <strong>{p.current?.memo ?? '—'}</strong>
          <span className="meta">
            {p.current
              ? `${PART_LABEL[p.current.part]} · #${p.current.order}`
              : ''}
          </span>
        </div>
        <div className="stage-card next">
          <span className="label">다음 순서</span>
          <strong>{p.next?.memo ?? '없음'}</strong>
          <span className="meta">
            {p.next ? `${PART_LABEL[p.next.part]} · #${p.next.order}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
