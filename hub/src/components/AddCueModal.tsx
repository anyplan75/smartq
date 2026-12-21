import { useState } from 'react';
import type { Cue, CuePart } from '../../../shared/types';
import { PART_LABEL } from '../format';

interface Props {
  onCreate: (partial: Partial<Cue>) => void;
  onClose: () => void;
}

export function AddCueModal({ onCreate, onClose }: Props) {
  const [memo, setMemo] = useState('새 큐');
  const [part, setPart] = useState<CuePart>('ALL');
  const [durationSec, setDurationSec] = useState(5);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal">
        <h3>큐 추가</h3>
        <label>
          메모
          <input value={memo} onChange={(e) => setMemo(e.target.value)} />
        </label>
        <label>
          대상 파트 (역할)
          <select
            value={part}
            onChange={(e) => setPart(e.target.value as CuePart)}
          >
            {Object.entries(PART_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          소요(초)
          <input
            type="number"
            min={1}
            value={durationSec}
            onChange={(e) => setDurationSec(Number(e.target.value) || 5)}
          />
        </label>
        <p className="hint">
          추가 후 「수정」에서 미디어 파일·자막을 붙일 수 있습니다.
        </p>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            취소
          </button>
          <button
            type="button"
            className="primary"
            onClick={() =>
              onCreate({
                memo: memo.trim() || '새 큐',
                part,
                durationSec,
              })
            }
          >
            추가
          </button>
        </div>
      </div>
    </div>
  );
}
