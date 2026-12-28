import type { HubStatus } from '../../../shared/types';

interface Props {
  status: HubStatus;
  onDismiss: (id: string) => void;
}

/**
 * 감지 신호로 온 제안 카드. 진행은 바로 아래의 기존 GO 버튼으로만 합니다.
 * 카드가 떠도 GO·UNDO·PANIC 자리가 밀리지 않도록 버튼 줄 위에 겹쳐 띄웁니다.
 */
export function SuggestionCard({ status, onDismiss }: Props) {
  const { suggestion } = status;
  if (!suggestion) return null;
  const cue = status.cueSheet.cues.find((c) => c.id === suggestion.cueId);
  const remainSec = Math.max(0, Math.ceil((suggestion.expiresAt - status.hubTimeMs) / 1000));

  return (
    <div className="suggestion-card" role="status">
      <div className="suggestion-body">
        <span className="suggestion-signal">
          제안 · {suggestion.label} 감지
          <span className="mono suggestion-remain">{remainSec}초</span>
        </span>
        <strong className="suggestion-cue">
          <span className="mono">#{cue?.order ?? '-'}</span> {cue?.memo ?? ''}
        </strong>
        <span className="suggestion-help">아래 GO를 누르면 이 큐가 나갑니다</span>
      </div>
      <button type="button" onClick={() => onDismiss(suggestion.id)}>
        무시
      </button>
    </div>
  );
}
