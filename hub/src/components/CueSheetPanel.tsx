import { useMemo, useState } from 'react';
import type { Cue, CuePart, HubStatus } from '../../../shared/types';
import { PART_LABEL } from '../format';
import { AddCueModal } from './AddCueModal';
import { CueEditModal } from './CueEditModal';

type Filter = 'ALL' | CuePart;

interface Props {
  status: HubStatus;
  busy: boolean;
  onGoto: (id: string) => void;
  onSkip: (id: string, skipped: boolean) => void;
  onReorder: (ids: string[]) => void;
  onAdd: (partial?: Partial<Cue>) => void;
  onEdit: (cue: Cue) => void;
  onDelete: (id: string) => void;
  onSplit: (id: string) => void;
  onMerge: (a: string, b: string) => void;
  onJump: (id: string) => void;
}

function cueMediaLabel(cue: Cue): string | null {
  const path = cue.payload?.mediaPath;
  if (typeof path === 'string' && path.trim()) return path.trim();
  const sub = cue.payload?.subtitleText;
  if (typeof sub === 'string' && sub.trim()) return '자막';
  return null;
}

export function CueSheetPanel({
  status,
  busy,
  onGoto,
  onSkip,
  onReorder,
  onAdd,
  onEdit,
  onDelete,
  onSplit,
  onMerge,
  onJump,
}: Props) {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [dragId, setDragId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<Cue | null>(null);
  const [adding, setAdding] = useState(false);
  const live = status.settings.showMode === 'LIVE';

  const tops = useMemo(
    () =>
      status.cueSheet.cues
        .filter((c) => !c.parentId)
        .sort((a, b) => a.order - b.order),
    [status.cueSheet.cues],
  );

  const filtered = useMemo(() => {
    if (filter === 'ALL') return tops;
    return tops.filter((c) => c.part === filter || c.part === 'ALL');
  }, [tops, filter]);

  // 초록 줄 = 지금 GO하면 나갈 큐. 마지막 큐까지 보냈으면 그 큐에 머뭅니다.
  const currentId = status.nextGoCueId ?? status.cueSheet.currentCueId;
  const nextId = useMemo(() => {
    const idx = tops.findIndex((c) => c.id === currentId);
    for (let i = idx + 1; i < tops.length; i++) {
      if (!tops[i].skipped) return tops[i].id;
    }
    return null;
  }, [tops, currentId]);

  const toggleSelect = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(-2),
    );
  };

  const onDrop = (targetId: string) => {
    if (!dragId || live || dragId === targetId) {
      setDragId(null);
      return;
    }
    const ids = tops.map((c) => c.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(from, 1);
    ids.splice(to, 0, dragId);
    setDragId(null);
    onReorder(ids);
  };

  const tabs: Filter[] = [
    'ALL',
    'LIGHTING',
    'AUDIO',
    'VIDEO',
    'INTERCOM',
    'SUBTITLE',
  ];

  return (
    <section className="cuesheet-panel">
      <div className="filter-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            className={filter === t ? 'tab active' : 'tab'}
            onClick={() => setFilter(t)}
          >
            {t === 'ALL' ? '전체' : PART_LABEL[t]}
          </button>
        ))}
      </div>

      <div className="sheet-toolbar">
        <button
          type="button"
          disabled={busy || live}
          onClick={() => setAdding(true)}
        >
          추가
        </button>
        <button
          type="button"
          disabled={busy || live || selected.length !== 2}
          onClick={() => {
            if (selected.length === 2) onMerge(selected[0], selected[1]);
          }}
        >
          병합
        </button>
        {live && <span className="live-hint">LIVE — 삭제·순서변경 잠금</span>}
      </div>

      <ul className="cue-list">
        {filtered.map((cue) => {
          const isCurrent = cue.id === currentId;
          const isNext = cue.id === nextId;
          const rowClass = [
            'cue-row',
            isCurrent ? 'current' : '',
            isNext ? 'next' : '',
            cue.skipped ? 'skipped' : '',
            selected.includes(cue.id) ? 'selected' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <li
              key={cue.id}
              className={rowClass}
              draggable={!live && !busy}
              onDragStart={() => setDragId(cue.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => onDrop(cue.id)}
            >
              <button
                type="button"
                className="cue-main"
                onClick={() => onGoto(cue.id)}
                onDoubleClick={() => !live && setEditing(cue)}
              >
                <span className="cue-order">{cue.order}</span>
                <span className="cue-memo">{cue.memo || cue.id}</span>
                <span className="cue-meta">
                  {PART_LABEL[cue.part]} · {cue.kind} · {cue.durationSec}s
                  {cueMediaLabel(cue) ? ` · 📎 ${cueMediaLabel(cue)}` : ''}
                </span>
              </button>
              <div className="cue-actions">
                <button
                  type="button"
                  className="mini"
                  disabled={busy}
                  onClick={() => toggleSelect(cue.id)}
                >
                  선택
                </button>
                <button
                  type="button"
                  className="mini"
                  disabled={busy || live}
                  onClick={() => setEditing(cue)}
                >
                  수정
                </button>
                <button
                  type="button"
                  className="mini"
                  disabled={busy || live}
                  onClick={() => onSplit(cue.id)}
                >
                  분할
                </button>
                <button
                  type="button"
                  className="mini"
                  disabled={busy || live}
                  onClick={() => onSkip(cue.id, !cue.skipped)}
                >
                  {cue.skipped ? '복구' : 'SKIP'}
                </button>
                <button
                  type="button"
                  className="mini accent"
                  disabled={busy}
                  title="1~직전 이력 역산 후 RESTORE_STATE"
                  onClick={() => onJump(cue.id)}
                >
                  이 시점으로 점프
                </button>
                <button
                  type="button"
                  className="mini danger-text"
                  disabled={busy || live}
                  onClick={() => {
                    const label = cue.memo || cue.id;
                    if (
                      window.confirm(
                        `큐 「${label}」을(를) 삭제할까요?\n(UNDO로 되돌릴 수 있습니다)`,
                      )
                    ) {
                      onDelete(cue.id);
                    }
                  }}
                >
                  삭제
                </button>
              </div>
            </li>
          );
        })}
        {filtered.length === 0 && (
          <li className="cue-empty">이 필터에 큐가 없습니다</li>
        )}
      </ul>

      {adding && (
        <AddCueModal
          onClose={() => setAdding(false)}
          onCreate={(partial) => {
            onAdd(partial);
            setAdding(false);
          }}
        />
      )}

      {editing && (
        <CueEditModal
          cue={editing}
          onClose={() => setEditing(null)}
          onSave={(c) => {
            onEdit(c);
            setEditing(null);
          }}
        />
      )}
    </section>
  );
}
