import { useMemo, useState } from 'react';
import { PanicButton } from '../components/PanicButton';
import { formatClock, formatMMSS, formatSignedMMSS, PART_LABEL } from '../format';
import { useProto } from '../state';
import type { CuePart, SideTab } from '../types';

const LAMP_PARTS: CuePart[] = [
  'LIGHTING',
  'AUDIO',
  'VIDEO',
  'INTERCOM',
  'SUBTITLE',
];

const FILTERS: Array<CuePart | 'ALL'> = [
  'ALL',
  'LIGHTING',
  'AUDIO',
  'VIDEO',
  'INTERCOM',
  'SUBTITLE',
];

export function MacMainView() {
  const p = useProto();
  const { state } = p;
  const live = state.showMode === 'LIVE';
  const [filter, setFilter] = useState<CuePart | 'ALL'>('ALL');
  const [sideTab, setSideTab] = useState<SideTab>('inspector');
  const [bannerDraft, setBannerDraft] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);

  const cues = useMemo(() => p.filteredCues(filter), [p, filter]);

  return (
    <div className={`mac-shell ${state.panicActive ? 'panic-glow' : ''}`}>
      {state.stageBanner?.text && (
        <div className={`mac-banner ${state.stageBanner.level}`}>
          {state.stageBanner.text}
        </div>
      )}

      <header className="mac-bar">
        <div className="mac-brand">
          <span className="brand">SmartQ</span>
          <span className="show-title">{state.title}</span>
        </div>

        <div className="mac-clocks">
          <div className="clock-block">
            <span className="clk-label">현재 시각</span>
            <span className="clk-value mono">{formatClock(p.nowMs)}</span>
          </div>
          <div className="clock-block">
            <span className="clk-label">남은 시간</span>
            <span className="clk-value mono accent-green">
              {formatMMSS(p.remainSec)}
            </span>
          </div>
          <div className="clock-block">
            <span className="clk-label">예정 대비</span>
            <span
              className={`clk-value mono ${
                state.endDeltaSec < 0 ? 'accent-amber' : 'accent-blue'
              }`}
            >
              {formatSignedMMSS(state.endDeltaSec)}
            </span>
          </div>
          <div className="offset-group">
            {([-5, -1, 1, 5] as const).map((m) => (
              <button
                key={m}
                type="button"
                className="chip"
                disabled={live}
                title={live ? 'LIVE에서는 보정 불가' : undefined}
                onClick={() => p.offset(m)}
              >
                {m > 0 ? `+${m}` : m}
              </button>
            ))}
            <span className="offset-hint mono">
              보정 {state.scheduleOffsetMin >= 0 ? '+' : ''}
              {state.scheduleOffsetMin}분
            </span>
          </div>
        </div>

        <div className="mac-lamps" aria-label="파트 연결 상태">
          {LAMP_PARTS.map((part) => (
            <div key={part} className="lamp">
              <span className={`lamp-dot ${state.connectionLamps[part]}`} />
              <span>{PART_LABEL[part]}</span>
            </div>
          ))}
        </div>

        <div className="mac-actions">
          <button type="button" className="ghost" onClick={() => setAiOpen(true)}>
            AI 가져오기
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => setMediaOpen(true)}
          >
            미디어 검증
          </button>
          <div className="mode-toggle" role="group" aria-label="리허설/LIVE">
            <button
              type="button"
              className={!live ? 'mode-btn active' : 'mode-btn'}
              onClick={() => p.setMode('REHEARSAL')}
            >
              리허설
            </button>
            <button
              type="button"
              className={live ? 'mode-btn live active' : 'mode-btn live'}
              onClick={() => p.setMode('LIVE')}
            >
              LIVE
            </button>
          </div>
        </div>
      </header>

      <div className="mac-body">
        <section className="cue-col" aria-label="큐시트">
          <div className="filter-row">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                className={filter === f ? 'tab active' : 'tab'}
                onClick={() => setFilter(f)}
              >
                {f === 'ALL' ? '전체' : PART_LABEL[f]}
              </button>
            ))}
          </div>
          <ul className="cue-list">
            {cues.map((c) => {
              const isCurrent = c.id === state.currentCueId;
              const isNext = c.id === p.next?.id;
              return (
                <li
                  key={c.id}
                  className={[
                    'cue-row',
                    isCurrent ? 'current' : '',
                    isNext ? 'next' : '',
                    c.skipped ? 'skipped' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <span className="cue-ord mono">#{c.order}</span>
                  <div className="cue-main">
                    <strong>{c.memo}</strong>
                    <span className="cue-meta">
                      {PART_LABEL[c.part]} · {formatMMSS(c.durationSec)}
                      {c.autoFollow ? ' · 자동' : ''}
                    </span>
                  </div>
                  <div className="cue-ops">
                    <button
                      type="button"
                      disabled={c.skipped}
                      onClick={() => p.gotoCue(c.id)}
                    >
                      이동
                    </button>
                    <button
                      type="button"
                      disabled={live}
                      onClick={() => p.jumpCue(c.id)}
                    >
                      점프
                    </button>
                    <button
                      type="button"
                      disabled={live}
                      onClick={() => p.skipCue(c.id)}
                    >
                      {c.skipped ? '복구' : 'SKIP'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <aside className="right-col" aria-label="모니터·인스펙터">
          <div className="monitor-card">
            <div className="monitor-head">
              <span>프로그램 모니터</span>
              <span className={`live-pill ${live ? 'on' : ''}`}>
                {live ? 'LIVE' : '리허설'}
              </span>
            </div>
            <div className="monitor-screen">
              {state.panicActive ? (
                <div className="monitor-panic">BLACKOUT</div>
              ) : (
                <>
                  <p className="mon-cue">{p.current?.memo ?? '—'}</p>
                  <p className="mon-remain mono">{formatMMSS(p.remainSec)}</p>
                  <p className="mon-next">다음 · {p.next?.memo ?? '없음'}</p>
                </>
              )}
            </div>
          </div>

          <div className="active-cues">
            <div className="section-label">Active Cues</div>
            {state.activeMeters.map((m) => (
              <div key={m.part} className="meter-row">
                <span className="meter-name">{m.label}</span>
                <div className="meter-track">
                  <div
                    className={`meter-fill ${m.muted ? 'muted' : ''}`}
                    style={{ width: `${Math.round(m.level * 100)}%` }}
                  />
                </div>
                <span className="mono meter-val">
                  {m.muted ? 'MUTE' : `${Math.round(m.level * 100)}`}
                </span>
              </div>
            ))}
            <label className="volume-row">
              <span>마스터 볼륨</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={state.masterVolume}
                onChange={(e) => p.setVolume(Number(e.target.value))}
              />
              <span className="mono">
                {Math.round(state.masterVolume * 100)}%
              </span>
            </label>
          </div>

          <div className="side-tabs">
            {(
              [
                ['inspector', '인스펙터'],
                ['cart', '카트'],
                ['log', '로그'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={sideTab === id ? 'tab active' : 'tab'}
                onClick={() => setSideTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="side-panel">
            {sideTab === 'inspector' && (
              <div className="inspector">
                {p.current ? (
                  <>
                    <h3>
                      #{p.current.order} {p.current.memo}
                    </h3>
                    <p>{p.current.detail}</p>
                    <dl>
                      <div>
                        <dt>파트</dt>
                        <dd>{PART_LABEL[p.current.part]}</dd>
                      </div>
                      <div>
                        <dt>길이</dt>
                        <dd className="mono">
                          {formatMMSS(p.current.durationSec)}
                        </dd>
                      </div>
                      <div>
                        <dt>예정</dt>
                        <dd className="mono">
                          {p.current.scheduledAt
                            ? formatClock(
                                new Date(p.current.scheduledAt).getTime(),
                              )
                            : '수동'}
                        </dd>
                      </div>
                    </dl>
                  </>
                ) : (
                  <p className="muted">선택된 큐 없음</p>
                )}
              </div>
            )}
            {sideTab === 'cart' && (
              <div className="cart">
                <p className="muted">긴급 메시지 · 무대 타이머 연동</p>
                <div className="banner-edit">
                  <input
                    value={bannerDraft}
                    placeholder="사회자 화면에 표시할 문구"
                    onChange={(e) => setBannerDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      if (!bannerDraft.trim()) return;
                      p.sendBanner(bannerDraft.trim(), 'urgent');
                    }}
                  >
                    전송
                  </button>
                  <button type="button" onClick={() => p.clearBanner()}>
                    지우기
                  </button>
                </div>
                {state.stageBanner?.text && (
                  <p className="banner-preview urgent">
                    표시 중: {state.stageBanner.text}
                  </p>
                )}
              </div>
            )}
            {sideTab === 'log' && (
              <ul className="log-list">
                {state.logs.map((l) => (
                  <li key={l.id} className={`log-${l.level}`}>
                    <span className="mono">{formatClock(l.at)}</span>
                    <span>{l.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      <footer className="mac-transport">
        <div className="transport-left">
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
            className={
              state.autoFollowPaused ? 'auto-btn paused' : 'auto-btn'
            }
            onClick={() => p.togglePause()}
          >
            {state.autoFollowPaused
              ? '일시정지됨 · 수동'
              : '자동진행 ON'}
          </button>
        </div>

        <button
          type="button"
          className="go-btn"
          disabled={p.goLocked || !p.next || state.panicActive}
          onClick={() => p.go()}
        >
          {p.goLocked
            ? `GO ${(p.lockRemainMs / 1000).toFixed(1)}s`
            : 'GO'}
        </button>

        <div className="transport-right">
          <div className="panic-zone">
            <PanicButton onPanic={() => p.panic()} />
            <span className="panic-hint">0.8초 길게 또는 두 번</span>
          </div>
          {state.panicActive && (
            <button type="button" className="ghost" onClick={() => p.clearPanic()}>
              패닉 해제
            </button>
          )}
        </div>
      </footer>

      {aiOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => setAiOpen(false)}>
          <div
            className="modal"
            role="dialog"
            aria-label="AI 큐시트 가져오기"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>AI 큐시트 가져오기</h2>
            <p>
              CSV·XLSX 또는 촬영본(JPG/PNG/PDF)을 올리면 큐시트로 미리보기합니다.
              이 프로토타입에서는 샘플 데이터만 표시합니다.
            </p>
            <ul className="sample-ai">
              <li>하우스 오픈 → 조명</li>
              <li>입장 BGM → 음향</li>
              <li>본공연 1막 → 전체 동기</li>
            </ul>
            <button type="button" className="primary" onClick={() => setAiOpen(false)}>
              닫기
            </button>
          </div>
        </div>
      )}

      {mediaOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setMediaOpen(false)}
        >
          <div
            className="modal"
            role="dialog"
            aria-label="미디어 사전 검증"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>미디어 사전 검증</h2>
            <ul className="issue-list">
              {state.mediaIssues.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <button
              type="button"
              className="primary"
              onClick={() => setMediaOpen(false)}
            >
              닫기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
