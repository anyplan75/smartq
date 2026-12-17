import type { ConnectionLamp, Cue, CuePart, HubStatus, ShowMode } from '../../../shared/types';
import { formatClock, formatMMSS, formatSignedMMSS, PART_LABEL } from '../format';

const LAMP_ORDER: CuePart[] = ['LIGHTING', 'AUDIO', 'VIDEO', 'INTERCOM', 'SUBTITLE'];

function remainingSec(status: HubStatus, current: Cue | null, nowMs: number): number {
  if (!current) return 0;
  if (!status.currentCueStartedAt) return current.durationSec;
  const elapsed = (nowMs - status.currentCueStartedAt) / 1000;
  return Math.max(0, current.durationSec - elapsed);
}

interface Props {
  status: HubStatus;
  nowMs: number;
  busy: boolean;
  onOffset: (m: -5 | -1 | 1 | 5) => void;
  onMode: (mode: ShowMode) => void;
}

export function ControlBar({ status, nowMs, busy, onOffset, onMode }: Props) {
  const sheet = status.cueSheet;
  const current =
    sheet.cues.find((c) => c.id === sheet.currentCueId && !c.parentId) ?? null;
  const remain = remainingSec(status, current, nowMs);
  const live = status.settings.showMode === 'LIVE';

  return (
    <header className="control-bar">
      <div className="bar-brand">
        <span className="brand-mark">SmartQ</span>
        <span className="bar-clock">{formatClock(nowMs)}</span>
      </div>

      <div className="bar-timing">
        <div className="timing-block">
          <span className="timing-label">현재 큐 남은</span>
          <span className="timing-value mono">{formatMMSS(remain)}</span>
        </div>
        <div className="timing-block">
          <span className="timing-label">예정종료 대비</span>
          <span
            className={`timing-value mono ${
              (status.endDeltaSec ?? 0) < 0 ? 'late' : 'early'
            }`}
          >
            {formatSignedMMSS(status.endDeltaSec)}
          </span>
        </div>
        <div className="offset-btns">
          {([-5, -1, 1, 5] as const).map((m) => (
            <button
              key={m}
              type="button"
              className="chip"
              disabled={busy || live}
              title={live ? 'LIVE에서는 보정 불가' : `${m > 0 ? '+' : ''}${m}분`}
              onClick={() => onOffset(m)}
            >
              {m > 0 ? `+${m}` : m}
            </button>
          ))}
        </div>
      </div>

      <div className="bar-lamps" aria-label="파트 연결 상태">
        {LAMP_ORDER.map((part) => {
          const lamp: ConnectionLamp = status.connectionLamps[part] ?? 'gray';
          return (
            <div key={part} className="lamp" title={PART_LABEL[part]}>
              <span className={`lamp-dot ${lamp}`} />
              <span className="lamp-name">{PART_LABEL[part]}</span>
            </div>
          );
        })}
      </div>

      <div className="mode-toggle" role="group" aria-label="리허설/본공연">
        <button
          type="button"
          className={!live ? 'mode-btn active' : 'mode-btn'}
          disabled={busy}
          onClick={() => onMode('REHEARSAL')}
        >
          리허설
        </button>
        <button
          type="button"
          className={live ? 'mode-btn live active' : 'mode-btn live'}
          disabled={busy}
          onClick={() => onMode('LIVE')}
        >
          LIVE
        </button>
      </div>
    </header>
  );
}
