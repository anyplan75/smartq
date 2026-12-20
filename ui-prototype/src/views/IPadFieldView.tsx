import { PanicButton } from '../components/PanicButton';
import { formatMMSS, PART_LABEL } from '../format';
import { useProto } from '../state';

/**
 * 아이패드 현장 제어 — 엄지로 누르기 쉬운 하단 GO,
 * 오른손 엄지 구역의 PANIC 기둥.
 */
export function IPadFieldView() {
  const p = useProto();
  const { state } = p;
  const live = state.showMode === 'LIVE';

  return (
    <div className={`ipad-shell ${state.panicActive ? 'panic-glow' : ''}`}>
      <header className="ipad-top">
        <div>
          <span className="brand">SmartQ</span>
          <span className={`mode-tag ${live ? 'live' : ''}`}>
            {live ? 'LIVE' : '리허설'}
          </span>
        </div>
        <div className="ipad-remain">
          <span className="clk-label">남은</span>
          <span className="mono huge">{formatMMSS(p.remainSec)}</span>
        </div>
        <button
          type="button"
          className="mode-btn"
          onClick={() => p.setMode(live ? 'REHEARSAL' : 'LIVE')}
        >
          {live ? '리허설로' : 'LIVE 잠금'}
        </button>
      </header>

      {state.stageBanner?.text && (
        <div className={`ipad-banner ${state.stageBanner.level}`}>
          {state.stageBanner.text}
        </div>
      )}

      <div className="ipad-body">
        <div className="ipad-cues">
          <article className="ipad-card current">
            <span className="label">현재</span>
            <strong>{p.current?.memo ?? '—'}</strong>
            <span className="meta">
              {p.current
                ? `${PART_LABEL[p.current.part]} · #${p.current.order}`
                : ''}
            </span>
          </article>
          <article className="ipad-card next">
            <span className="label">다음</span>
            <strong>{p.next?.memo ?? '없음'}</strong>
            <span className="meta">
              {p.next ? `${PART_LABEL[p.next.part]} · #${p.next.order}` : ''}
            </span>
          </article>

          <ul className="ipad-list">
            {p.filteredCues('ALL').map((c) => (
              <li
                key={c.id}
                className={[
                  c.id === state.currentCueId ? 'current' : '',
                  c.id === p.next?.id ? 'next' : '',
                  c.skipped ? 'skipped' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <button
                  type="button"
                  className="ipad-cue-hit"
                  disabled={c.skipped}
                  onClick={() => p.gotoCue(c.id)}
                >
                  <span className="mono">#{c.order}</span>
                  <span>{c.memo}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <aside className="ipad-panic-rail" aria-label="긴급 정지">
          <PanicButton
            className="panic-rail-btn"
            onPanic={() => p.panic()}
            label="PANIC"
          />
          <span className="panic-hint">길게 0.8초</span>
          {state.panicActive && (
            <button
              type="button"
              className="clear-panic"
              onClick={() => p.clearPanic()}
            >
              해제
            </button>
          )}
        </aside>
      </div>

      <footer className="ipad-transport">
        <button
          type="button"
          className="undo-btn"
          disabled={!state.canUndo}
          onClick={() => p.undo()}
        >
          UNDO
        </button>
        <button
          type="button"
          className="go-btn thumb-go"
          disabled={p.goLocked || !p.next || state.panicActive}
          onClick={() => p.go()}
        >
          {p.goLocked
            ? `GO ${(p.lockRemainMs / 1000).toFixed(1)}s`
            : 'GO'}
        </button>
        <button
          type="button"
          className={state.autoFollowPaused ? 'auto-btn paused' : 'auto-btn'}
          onClick={() => p.togglePause()}
        >
          {state.autoFollowPaused ? '일시정지' : '자동'}
        </button>
      </footer>
    </div>
  );
}
