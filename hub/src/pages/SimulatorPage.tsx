/**
 * SmartQ 파트 시뮬레이터
 * 가상 조명·인터컴·음향·영상을 동시에 띄워 1~3단계 동기화를 검증합니다.
 * 실행 오차는 0.01초(10ms) 단위로 표시합니다.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ShowClient,
  type GoMeta,
  type ShowClientRole,
} from '../../../sdk/show-client';
import type { Cue, RestoreStateSnapshot } from '../../../shared/types';

const ROLES: ShowClientRole[] = ['LIGHTING', 'INTERCOM', 'AUDIO', 'VIDEO'];

const ROLE_LABEL: Record<ShowClientRole, string> = {
  LIGHTING: '조명',
  INTERCOM: '인터컴',
  AUDIO: '음향',
  VIDEO: '영상',
};

interface SimLog {
  id: string;
  at: number;
  role: ShowClientRole | 'SYS';
  kind: 'info' | 'go' | 'ack' | 'panic' | 'restore' | 'error';
  text: string;
}

interface PartState {
  connected: boolean;
  lastCue: string;
  lastErrorSec: string;
  offsetMs: number;
  panicCount: number;
  goCount: number;
}

function emptyParts(): Record<ShowClientRole, PartState> {
  return {
    LIGHTING: { connected: false, lastCue: '—', lastErrorSec: '—', offsetMs: 0, panicCount: 0, goCount: 0 },
    INTERCOM: { connected: false, lastCue: '—', lastErrorSec: '—', offsetMs: 0, panicCount: 0, goCount: 0 },
    AUDIO: { connected: false, lastCue: '—', lastErrorSec: '—', offsetMs: 0, panicCount: 0, goCount: 0 },
    VIDEO: { connected: false, lastCue: '—', lastErrorSec: '—', offsetMs: 0, panicCount: 0, goCount: 0 },
  };
}

export function SimulatorPage() {
  const [hubHost, setHubHost] = useState('127.0.0.1');
  const [port, setPort] = useState(43600);
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<SimLog[]>([]);
  const [parts, setParts] = useState(emptyParts);
  const clientsRef = useRef<ShowClient[]>([]);

  const pushLog = useCallback(
    (role: SimLog['role'], kind: SimLog['kind'], text: string) => {
      setLogs((prev) =>
        [
          {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            at: Date.now(),
            role,
            kind,
            text,
          },
          ...prev,
        ].slice(0, 400),
      );
    },
    [],
  );

  const stop = useCallback(() => {
    for (const c of clientsRef.current) c.disconnect();
    clientsRef.current = [];
    setRunning(false);
    pushLog('SYS', 'info', '시뮬레이터 중지');
  }, [pushLog]);

  const start = useCallback(() => {
    stop();
    setParts(emptyParts());
    setLogs([]);
    const created: ShowClient[] = [];

    for (const role of ROLES) {
      const client = new ShowClient({
        hubHost,
        port,
        role,
        name: `시뮬-${ROLE_LABEL[role]}`,
      });

      client.onConnectionChange = (ok) => {
        setParts((p) => ({
          ...p,
          [role]: { ...p[role], connected: ok, offsetMs: client.clockOffsetMs },
        }));
        pushLog(role, 'info', ok ? '연결됨' : '끊김');
      };

      client.onLog = (line) => {
        if (line.includes('ACK') || line.includes('ack')) return;
        pushLog(role, 'info', line.replace(`[${role}] `, ''));
      };

      client.onStandby = (cue, sec) => {
        pushLog(role, 'info', `STANDBY ${sec}s · ${cue.memo || cue.id}`);
      };

      client.onGo = (cue: Cue, meta: GoMeta) => {
        const errSec = (meta.errorMs / 1000).toFixed(2);
        setParts((p) => ({
          ...p,
          [role]: {
            ...p[role],
            lastCue: cue.memo || cue.id,
            lastErrorSec: `${errSec}s`,
            offsetMs: client.clockOffsetMs,
            goCount: p[role].goCount + 1,
          },
        }));
        pushLog(
          role,
          'go',
          `GO ${cue.id} · ACK 자동 · 오차 ${errSec}s (${meta.errorMs.toFixed(0)}ms)`,
        );
        pushLog(role, 'ack', `ACK 전송 ref=${meta.msgId} (≤500ms)`);
      };

      client.onPanic = (reason) => {
        setParts((p) => ({
          ...p,
          [role]: { ...p[role], panicCount: p[role].panicCount + 1 },
        }));
        pushLog(role, 'panic', `PANIC ACK · ${reason || 'operator'}`);
      };

      client.onRestoreState = (state: RestoreStateSnapshot, targetCueId: string) => {
        pushLog(
          role,
          'restore',
          `RESTORE → ${targetCueId} (적용 ${state.appliedCueIds.length}개)`,
        );
      };

      client.connect();
      created.push(client);
    }

    clientsRef.current = created;
    setRunning(true);
    pushLog('SYS', 'info', `4파트 기동 → ws://${hubHost}:${port}/ws`);
  }, [hubHost, port, pushLog, stop]);

  useEffect(() => () => stop(), [stop]);

  return (
    <div className="sim-root">
      <header className="sim-head">
        <div>
          <h1 className="brand-mark">SmartQ 시뮬레이터</h1>
          <p className="hint">가상 조명·인터컴·음향·영상 · 오차 0.01초 단위 · ACK/PANIC 로그</p>
        </div>
        <div className="sim-controls">
          <label>
            허브 IP
            <input value={hubHost} onChange={(e) => setHubHost(e.target.value)} disabled={running} />
          </label>
          <label>
            포트
            <input
              type="number"
              value={port}
              onChange={(e) => setPort(Number(e.target.value) || 43600)}
              disabled={running}
            />
          </label>
          {!running ? (
            <button type="button" className="primary" onClick={start}>
              4파트 동시 기동
            </button>
          ) : (
            <button type="button" onClick={stop}>
              중지
            </button>
          )}
          <a className="linkish" href="#/">
            제어기로
          </a>
        </div>
      </header>

      <div className="sim-parts">
        {ROLES.map((role) => {
          const s = parts[role];
          return (
            <div key={role} className={`sim-card ${s.connected ? 'on' : 'off'}`}>
              <div className="sim-card-title">
                <span className={`lamp-dot ${s.connected ? 'green' : 'red'}`} />
                {ROLE_LABEL[role]}
                <code>{role}</code>
              </div>
              <dl>
                <div>
                  <dt>최근 큐</dt>
                  <dd>{s.lastCue}</dd>
                </div>
                <div>
                  <dt>실행 오차</dt>
                  <dd className="mono">{s.lastErrorSec}</dd>
                </div>
                <div>
                  <dt>clockOffset</dt>
                  <dd className="mono">{s.offsetMs.toFixed(0)}ms</dd>
                </div>
                <div>
                  <dt>GO / PANIC</dt>
                  <dd>
                    {s.goCount} / {s.panicCount}
                  </dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>

      <section className="sim-log-panel">
        <h2>로그 (GO · ACK · PANIC · RESTORE)</h2>
        <ul className="sim-log">
          {logs.map((l) => (
            <li key={l.id} className={`sim-log-item ${l.kind}`}>
              <span className="mono time">
                {new Date(l.at).toLocaleTimeString('ko-KR', { hour12: false })}.
                {String(l.at % 1000).padStart(3, '0')}
              </span>
              <span className="role">{l.role}</span>
              <span className="text">{l.text}</span>
            </li>
          ))}
          {logs.length === 0 && <li className="hint">기동 후 허브에서 GO/PANIC/점프를 실행하세요</li>}
        </ul>
      </section>
    </div>
  );
}
