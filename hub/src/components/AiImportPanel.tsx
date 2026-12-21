import { useState } from 'react';
import type { Cue, CueSheet } from '../../../shared/types';
import { postImportApply, postImportPreview } from '../api';

interface Props {
  busy: boolean;
  onApplied: () => void;
  onError: (msg: string) => void;
}

export function AiImportPanel({ busy, onApplied, onError }: Props) {
  const [preview, setPreview] = useState<CueSheet | null>(null);
  const [method, setMethod] = useState<string>('');
  const [working, setWorking] = useState(false);

  const onFile = async (file: File | null) => {
    if (!file) return;
    setWorking(true);
    try {
      const result = await postImportPreview(file);
      if (!result.ok) {
        onError(result.error || '가져오기 실패');
        setPreview(null);
        return;
      }
      setPreview(result.previewSheet);
      setMethod(result.method);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setWorking(false);
    }
  };

  const updateCue = (id: string, patch: Partial<Cue>) => {
    if (!preview) return;
    setPreview({
      ...preview,
      cues: preview.cues.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const apply = async () => {
    if (!preview) return;
    setWorking(true);
    try {
      await postImportApply(preview);
      setPreview(null);
      onApplied();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setWorking(false);
    }
  };

  return (
    <section className="panel-box">
      <h3>AI / 표 큐시트 가져오기</h3>
      <p className="hint">
        CSV·XLSX는 오프라인 가능. JPG·PNG·PDF는 .env의 AI 키 + 인터넷 필요.
      </p>
      <div className="upload-row">
        <label className={`file-btn${busy || working ? ' disabled' : ''}`}>
          {working ? '불러오는 중…' : '큐시트 파일 선택'}
          <input
            type="file"
            accept=".csv,.xlsx,.xls,.jpg,.jpeg,.png,.pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={busy || working}
            onChange={(e) => {
              void onFile(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {method && <p className="hint">방식: {method}</p>}
      {preview && (
        <div className="import-preview">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>메모</th>
                <th>파트</th>
                <th>초</th>
              </tr>
            </thead>
            <tbody>
              {preview.cues
                .filter((c) => !c.parentId)
                .map((c) => (
                  <tr key={c.id}>
                    <td>{c.order}</td>
                    <td>
                      <input
                        value={c.memo}
                        onChange={(e) => updateCue(c.id, { memo: e.target.value })}
                      />
                    </td>
                    <td>
                      <select
                        value={c.part}
                        onChange={(e) =>
                          updateCue(c.id, {
                            part: e.target.value as Cue['part'],
                          })
                        }
                      >
                        <option value="ALL">전체</option>
                        <option value="LIGHTING">조명</option>
                        <option value="AUDIO">음향</option>
                        <option value="VIDEO">영상</option>
                        <option value="INTERCOM">인터컴</option>
                        <option value="SUBTITLE">자막</option>
                      </select>
                    </td>
                    <td>
                      <input
                        type="number"
                        min={1}
                        value={c.durationSec}
                        onChange={(e) =>
                          updateCue(c.id, {
                            durationSec: Number(e.target.value) || 1,
                          })
                        }
                      />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <div className="row-actions">
            <button type="button" className="primary" disabled={working} onClick={() => void apply()}>
              큐시트에 적용
            </button>
            <button type="button" disabled={working} onClick={() => setPreview(null)}>
              취소
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
