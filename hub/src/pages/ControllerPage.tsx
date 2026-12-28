import { useCallback, useEffect, useState } from 'react';
import type { Cue, ShowMode } from '../../../shared/types';
import {
  deleteCue,
  postAddCue,
  postAutoFollow,
  postDismissSuggestion,
  postGo,
  postGoLockSec,
  postGoto,
  postJump,
  postMerge,
  postMode,
  postOffset,
  postPanic,
  postReorder,
  postSkip,
  postSplit,
  postStageBanner,
  postUndo,
  putCue,
} from '../api';
import { AiImportPanel } from '../components/AiImportPanel';
import { AiKeySettings } from '../components/AiKeySettings';
import { ControlBar } from '../components/ControlBar';
import { CueSheetPanel } from '../components/CueSheetPanel';
import { MediaOutputPanel } from '../components/MediaOutputPanel';
import { TransportBar } from '../components/TransportBar';
import { WatcherSettings } from '../components/WatcherSettings';
import { useHubConnection } from '../hooks/useHubConnection';

/** 해시 전용 `<a target=_blank>` 는 빈 탭만 열리는 경우가 있어, 전체 URL로 새 창을 연다 */
function openHubScreen(route: 'stage' | 'sim' | 'pro') {
  const url = new URL(window.location.href);
  url.hash = `/${route}`;
  const opened = window.open(url.toString(), `smartq-${route}`, 'noopener,noreferrer');
  if (!opened) {
    window.location.hash = `/${route}`;
  }
}

export function ControllerPage() {
  const { status, online, error, syncGen, syncFull, applyStatus } =
    useHubConnection();
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [goLockedUntil, setGoLockedUntil] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [bannerText, setBannerText] = useState('');

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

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
          applyStatus(result as import('../../../shared/types').HubStatus);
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

  // 잠금은 서버가 재므로 다른 기기에서 GO해도 이 화면의 버튼이 함께 잠깁니다.
  useEffect(() => {
    if (status) setGoLockedUntil(Date.now() + status.goLockRemainMs);
  }, [status]);

  const handleGo = () =>
    void run(async () => {
      try {
        await postGo();
      } finally {
        await syncFull().catch(() => undefined);
      }
    });

  const goLocked = Date.now() < goLockedUntil;
  const lockRemainMs = Math.max(0, goLockedUntil - nowMs);

  if (!status) {
    return (
      <div className="shell boot">
        <h1 className="brand-mark">SmartQ</h1>
        <p className="boot-msg">
          {error ? `허브 연결 재시도 중… (${error})` : '허브에 연결하는 중…'}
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

      <main className="main main-split">
        <CueSheetPanel
          status={status}
          busy={busy || !online}
          onGoto={(id) => void run(() => postGoto(id))}
          onSkip={(id, skipped) => void run(() => postSkip(id, skipped))}
          onReorder={(ids) => void run(() => postReorder(ids))}
          onAdd={(partial) => void run(() => postAddCue(partial))}
          onEdit={(cue: Cue) => void run(() => putCue(cue))}
          onDelete={(id) => void run(() => deleteCue(id))}
          onSplit={(id) => void run(() => postSplit(id))}
          onMerge={(a, b) => void run(() => postMerge(a, b))}
          onJump={(id) => void run(() => postJump(id))}
        />
        <aside className="side-panels">
          <AiImportPanel
            busy={busy}
            onApplied={() => void syncFull()}
            onError={(m) => {
              setToast(m);
              setTimeout(() => setToast(null), 4000);
            }}
          />
          <AiKeySettings busy={busy || !online} />
          <WatcherSettings busy={busy || !online} />
          <MediaOutputPanel busy={busy || !online} />
          <section className="panel-box">
            <h3>무대 긴급 메시지</h3>
            <p className="hint">사회자·무대 타이머 화면에 크게 표시됩니다</p>
            <div className="banner-edit">
              <input
                value={bannerText}
                placeholder="예: 잠시 대기 · 전원 무대 복귀"
                onChange={(e) => setBannerText(e.target.value)}
              />
              <div className="banner-edit-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(() => postStageBanner(bannerText, 'urgent'))
                  }
                >
                  배너 전송
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => postStageBanner('', 'info'))}
                >
                  지우기
                </button>
              </div>
            </div>
          </section>

          <section className="panel-box">
            <h3>화면 · 도구</h3>
            <div className="tool-actions">
              <button type="button" className="tool-btn" onClick={() => openHubScreen('stage')}>
                <span className="tool-btn-title">무대 타이머 열기</span>
                <span className="tool-btn-desc">
                  사회자용 큰 남은시간 · 긴급 배너 (별도 창)
                </span>
              </button>
              <button type="button" className="tool-btn" onClick={() => openHubScreen('sim')}>
                <span className="tool-btn-title">파트 시뮬레이터</span>
                <span className="tool-btn-desc">
                  조명·인터컴·음향·영상 가상 클라이언트로 GO/PANIC 점검
                </span>
              </button>
              <button type="button" className="tool-btn" onClick={() => openHubScreen('pro')}>
                <span className="tool-btn-title">관제 UI 샘플 미리보기</span>
                <span className="tool-btn-desc">
                  서버 없이 샘플 큐로 맥·패드·무대 화면만 미리 보는 데모
                </span>
              </button>
            </div>
          </section>
        </aside>
      </main>

      <TransportBar
        status={status}
        busy={busy || !online}
        showSuggestion={online}
        onDismissSuggestion={(id) => void run(() => postDismissSuggestion(id))}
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
