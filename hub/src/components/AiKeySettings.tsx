import { useEffect, useState } from 'react';
import { fetchAiKeyStatus, putAiKey } from '../api';

interface Props {
  busy?: boolean;
}

/**
 * OpenAI(SMARTQ_AI_API_KEY) 입력 폼
 * - 키는 서버 dataDir/secrets 에만 저장 (코드·번들 하드코딩 금지)
 * - GET 응답에 키 문자열을 받지 않음 (설정 여부만)
 */
export function AiKeySettings({ busy = false }: Props) {
  const [configured, setConfigured] = useState(false);
  const [draft, setDraft] = useState('');
  const [working, setWorking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const reload = async () => {
    try {
      const s = await fetchAiKeyStatus();
      setConfigured(s.configured);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  const save = async () => {
    setWorking(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await putAiKey(draft);
      setConfigured(res.configured);
      setDraft('');
      setMsg(res.message || (res.configured ? '저장됨' : '삭제됨'));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const clear = async () => {
    setWorking(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await putAiKey('');
      setConfigured(false);
      setDraft('');
      setMsg(res.message || '삭제됨');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const disabled = busy || working;

  return (
    <section className="panel-box ai-key-panel">
      <h3>OpenAI 키</h3>
      <p className="hint">
        사진·PDF 큐시트 가져오기용입니다. <strong>CSV·XLSX는 키 없이</strong> 됩니다.
        키는 이 맥 허브 로컬에만 저장되며 코드에 넣지 않습니다.
      </p>
      <p className={`ai-key-status ${configured ? 'on' : 'off'}`}>
        {configured ? '저장됨 · 사용 가능' : '아직 없음 · 아래에 붙여넣기'}
      </p>
      <div className="ai-key-form">
        <label className="field">
          OpenAI API 키
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={configured ? '새 키로 바꾸려면 붙여넣기' : 'sk-…'}
            value={draft}
            disabled={disabled}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <div className="banner-edit-actions">
          <button
            type="button"
            className="primary"
            disabled={disabled || !draft.trim()}
            onClick={() => void save()}
          >
            {working ? '저장 중…' : '저장'}
          </button>
          <button
            type="button"
            disabled={disabled || !configured}
            onClick={() => void clear()}
          >
            삭제
          </button>
        </div>
      </div>
      {msg && <p className="hint">{msg}</p>}
      {err && <p className="form-error">{err}</p>}
    </section>
  );
}
