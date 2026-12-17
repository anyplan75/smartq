import { useEffect, useState } from 'react';
import type { HubStatus } from '../../shared/types';
import { fetchStatus, postGo, postGoto, postPanic, postPrev } from './api';

function formatHubTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('ko-KR', { hour12: false });
}

export function App() {
  const [status, setStatus] = useState<HubStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const s = await fetchStatus();
        if (alive) {
          setStatus(s);
          setError(null);
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
    };
    void tick();
    const id = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      setStatus(await fetchStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const sheet = status?.cueSheet;
  const tops = (sheet?.cues ?? []).filter((c) => !c.parentId);

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1 className="brand">SmartQ</h1>
          <p className="sub">통합 쇼 컨트롤 중앙 허브 · 로컬망 단독</p>
        </div>
        <div className="clock">
          {status ? formatHubTime(status.hubTimeMs) : '--:--:--'}
        </div>
      </header>

      <div className="controls">
        <button
          className="primary"
          disabled={busy}
          onClick={() => void run(() => postGo())}
        >
          GO
        </button>
        <button disabled={busy} onClick={() => void run(() => postPrev())}>
          PREV
        </button>
        <button
          className="danger"
          disabled={busy}
          onClick={() => void run(() => postPanic())}
        >
          PANIC
        </button>
      </div>

      {error && (
        <div className="panel">
          <h2>연결</h2>
          <p style={{ color: 'var(--danger)', margin: 0 }}>{error}</p>
          <p className="meta">허브 서버가 8080에서 실행 중인지 확인하세요.</p>
        </div>
      )}

      <section className="panel">
        <h2>큐시트 {sheet ? `· ${sheet.title} v${sheet.version}` : ''}</h2>
        <table className="cue-table">
          <thead>
            <tr>
              <th>#</th>
              <th>ID</th>
              <th>파트</th>
              <th>종류</th>
              <th>메모</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {tops.map((cue) => (
              <tr
                key={cue.id}
                className={cue.id === sheet?.currentCueId ? 'current' : undefined}
              >
                <td>{cue.order}</td>
                <td>{cue.id}</td>
                <td>{cue.part}</td>
                <td>{cue.kind}</td>
                <td>{cue.memo}</td>
                <td>
                  <button
                    disabled={busy}
                    onClick={() => void run(() => postGoto(cue.id))}
                  >
                    GOTO
                  </button>
                </td>
              </tr>
            ))}
            {tops.length === 0 && (
              <tr>
                <td colSpan={6}>큐가 없습니다</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2>클라이언트</h2>
        <div className="clients">
          {(status?.clients ?? []).map((c) => (
            <div className="client" key={c.clientId}>
              <div className="name">{c.name}</div>
              <div className="meta">
                {c.part} · offset {c.clockOffsetMs}ms
              </div>
              <span className={`badge ${c.state === 'ONLINE' ? 'online' : 'offline'}`}>
                {c.state}
              </span>
            </div>
          ))}
          {(status?.clients?.length ?? 0) === 0 && (
            <p className="meta">등록된 클라이언트 없음 (ws://…/ws 로 REGISTER)</p>
          )}
        </div>
      </section>

      <section className="panel">
        <h2>경고</h2>
        <ul className="warnings">
          {(status?.warnings ?? []).slice(-10).reverse().map((w) => (
            <li key={w}>{w}</li>
          ))}
          {(status?.warnings?.length ?? 0) === 0 && (
            <li style={{ color: 'var(--muted)' }}>경고 없음</li>
          )}
        </ul>
      </section>
    </div>
  );
}
