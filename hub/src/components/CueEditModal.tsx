import { useState } from 'react';
import type { Cue, CueKind, CuePart } from '../../../shared/types';
import { PART_LABEL } from '../format';

interface Props {
  cue: Cue;
  onSave: (cue: Cue) => void;
  onClose: () => void;
}

export function CueEditModal({ cue, onSave, onClose }: Props) {
  const [draft, setDraft] = useState<Cue>({ ...cue });

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal">
        <h3>큐 수정</h3>
        <label>
          메모
          <input
            value={draft.memo}
            onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
          />
        </label>
        <label>
          파트
          <select
            value={draft.part}
            onChange={(e) =>
              setDraft({ ...draft, part: e.target.value as CuePart })
            }
          >
            {Object.entries(PART_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          종류
          <select
            value={draft.kind}
            onChange={(e) =>
              setDraft({ ...draft, kind: e.target.value as CueKind })
            }
          >
            <option value="SINGLE">SINGLE</option>
            <option value="GROUP_SYNC">GROUP_SYNC</option>
            <option value="GROUP_SEQ">GROUP_SEQ</option>
          </select>
        </label>
        <label>
          소요(초)
          <input
            type="number"
            min={1}
            value={draft.durationSec}
            onChange={(e) =>
              setDraft({ ...draft, durationSec: Number(e.target.value) || 1 })
            }
          />
        </label>
        <label>
          페이드(초)
          <input
            type="number"
            min={0}
            step={0.1}
            value={draft.fadeSec}
            onChange={(e) =>
              setDraft({ ...draft, fadeSec: Number(e.target.value) || 0 })
            }
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.autoFollow}
            onChange={(e) =>
              setDraft({ ...draft, autoFollow: e.target.checked })
            }
          />
          자동 이어가기 (autoFollow)
        </label>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            취소
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => onSave(draft)}
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
