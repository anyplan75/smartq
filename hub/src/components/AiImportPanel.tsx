import { useState } from 'react';
import type { Cue, CueSheet } from '../../../shared/types';
import { postImportApply, postImportPreview } from '../api';

interface Props {
  busy: boolean;
  onApplied: () => void;
  onError: (msg: string) => void;
}

const TABLE_ACCEPT =
  '.csv,.xlsx,.xls,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const AI_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf';

/** 사진·PDF + 키 미설정 안내 — 빨간 치명 오류/토스트로 올리지 않음 */
function isAiKeyGuidance(msg: string): boolean {
  return (
    msg.includes('SMARTQ_AI_API_KEY') ||
    (msg.includes('사진·PDF') && msg.includes('.env')) ||
    (msg.includes('이미지/PDF') && msg.includes('AI'))
  );
}

const AI_KEY_NOTICE =
  '사진·PDF만 OpenAI 키가 필요합니다. 아래 「OpenAI 키」칸에 붙여넣거나, CSV·XLSX는 「CSV·XLSX 선택」으로 키 없이 가져오세요.';

export function AiImportPanel({ busy, onApplied, onError }: Props) {
  const [preview, setPreview] = useState<CueSheet | null>(null);
  const [method, setMethod] = useState<string>('');
  const [working, setWorking] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const onFile = async (file: File | null, source: 'table' | 'ai') => {
    if (!file) return;
    setWorking(true);
    setLocalError(null);
    setAiNotice(null);
    try {
      const result = await postImportPreview(file);
      if (!result.ok) {
        const msg = result.error || '가져오기 실패';
        if (isAiKeyGuidance(msg) || (source === 'ai' && /AI|SMARTQ_AI|\.env/.test(msg))) {
          setAiNotice(AI_KEY_NOTICE);
          setPreview(null);
          return;
        }
        // 표 오류는 빨간 토스트로 키를 요구하는 인상을 주지 않음
        setLocalError(msg);
        setPreview(null);
        return;
      }
      setPreview(result.previewSheet);
      setMethod(result.method);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isAiKeyGuidance(msg)) {
        setAiNotice(AI_KEY_NOTICE);
      } else {
        setLocalError(msg);
        onError(msg);
      }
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
    setLocalError(null);
    setAiNotice(null);
    try {
      await postImportApply(preview);
      setPreview(null);
      setMethod('');
      onApplied();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLocalError(msg);
      onError(msg);
    } finally {
      setWorking(false);
    }
  };

  const disabled = busy || working;

  return (
    <section className="panel-box import-panel">
      <h3>큐시트 가져오기</h3>
      <p className="hint">
        <strong>CSV·XLSX</strong>는 키·인터넷·설정 없이 「CSV·XLSX 선택」만으로
        불러옵니다.
      </p>
      <div className="upload-row">
        <label className={`file-btn${disabled ? ' disabled' : ''}`}>
          {working ? '불러오는 중…' : 'CSV·XLSX 선택'}
          <input
            type="file"
            accept={TABLE_ACCEPT}
            disabled={disabled}
            onChange={(e) => {
              void onFile(e.target.files?.[0] ?? null, 'table');
              e.target.value = '';
            }}
          />
        </label>
        <label className={`file-btn secondary${disabled ? ' disabled' : ''}`}>
          {working ? '불러오는 중…' : '사진·PDF (AI)'}
          <input
            type="file"
            accept={AI_ACCEPT}
            disabled={disabled}
            onChange={(e) => {
              void onFile(e.target.files?.[0] ?? null, 'ai');
              e.target.value = '';
            }}
          />
        </label>
      </div>

      <details className="import-ai-fold">
        <summary>사진·PDF(AI)를 쓸 때만</summary>
        <p className="hint compact-hint">
          바로 아래 <strong>OpenAI 키</strong> 칸에 붙여 저장하세요 (로컬만
          보관). 개발용으로는 프로젝트 <code>.env</code>의{' '}
          <code>SMARTQ_AI_API_KEY</code>도 됩니다. CSV만 쓰면 키를 넣지 마세요.
        </p>
      </details>

      {aiNotice && (
        <div className="import-notice" role="status">
          <p>{aiNotice}</p>
          <button
            type="button"
            className="mini"
            onClick={() => setAiNotice(null)}
          >
            닫기
          </button>
        </div>
      )}
      {localError && <p className="form-error import-local-error">{localError}</p>}
      {method && (
        <p className="hint">
          방식:{' '}
          {method === 'local-table'
            ? '표 파일(오프라인)'
            : method === 'ai'
              ? 'AI 추출'
              : method}
        </p>
      )}
      {preview && (
        <div className="import-preview">
          <table>
            <thead>
              <tr>
                <th className="col-order">#</th>
                <th>메모</th>
                <th className="col-part">파트</th>
                <th className="col-sec">초</th>
              </tr>
            </thead>
            <tbody>
              {preview.cues
                .filter((c) => !c.parentId)
                .map((c) => (
                  <tr key={c.id}>
                    <td className="col-order">{c.order}</td>
                    <td>
                      <input
                        value={c.memo}
                        onChange={(e) => updateCue(c.id, { memo: e.target.value })}
                      />
                    </td>
                    <td className="col-part">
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
                    <td className="col-sec">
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
            <button
              type="button"
              className="primary"
              disabled={working}
              onClick={() => void apply()}
            >
              큐시트에 적용
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => {
                setPreview(null);
                setMethod('');
                setLocalError(null);
                setAiNotice(null);
              }}
            >
              취소
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
