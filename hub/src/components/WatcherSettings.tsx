import { useEffect, useState } from 'react';
import type { WatcherLinkStatus } from '../../../shared/types';
import { fetchWatcher, putWatcher } from '../api';

interface Props {
  busy?: boolean;
}

function describe(s: WatcherLinkStatus | null): string {
  if (!s) return '확인 중…';
  if (!s.url) return '꺼짐';
  if (!s.reachable) return '워쳐 허브가 응답하지 않습니다 · GO는 그대로 됩니다';
  if (s.delivery === 'failed') return '연결됨 · 마지막 큐 번호를 보내지 못함';
  if (s.delivery === 'ok') return `연결됨 · 큐 ${s.cueNumber} 전달됨`;
  return '연결됨';
}

/** 스마트 워쳐 허브 주소. GO 한 큐 번호를 워쳐에 알려 줍니다. */
export function WatcherSettings({ busy = false }: Props) {
  const [info, setInfo] = useState<WatcherLinkStatus | null>(null);
  const [draft, setDraft] = useState('');
  const [working, setWorking] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const reload = async (first: boolean) => {
      try {
        const s = await fetchWatcher();
        if (!alive) return;
        setInfo(s);
        if (first) setDraft(s.url);
      } catch {
        /* 허브 끊김은 화면 위쪽 배너가 알려 줍니다 */
      }
    };
    void reload(true);
    const id = setInterval(() => void reload(false), 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const save = async (url: string) => {
    setWorking(true);
    setErr(null);
    try {
      const s = await putWatcher(url);
      setInfo(s);
      setDraft(s.url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const disabled = busy || working;
  const connected = Boolean(info?.url && info.reachable);

  return (
    <section className="panel-box">
      <h3>스마트 워쳐 연결</h3>
      <p className="hint">
        GO 한 큐 번호를 워쳐 허브에 알려 줍니다. 제안을 받는 설정은 워쳐 허브 쪽에서 켭니다.
      </p>
      <p className={`ai-key-status ${connected ? 'on' : 'off'}`}>{describe(info)}</p>
      <div className="banner-edit">
        <input
          value={draft}
          aria-label="워쳐 허브 주소"
          placeholder="예: http://192.168.0.10:43500"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="banner-edit-actions">
          <button
            type="button"
            className="primary"
            disabled={disabled || !draft.trim()}
            onClick={() => void save(draft)}
          >
            {working ? '확인 중…' : '저장'}
          </button>
          <button type="button" disabled={disabled || !info?.url} onClick={() => void save('')}>
            끄기
          </button>
        </div>
      </div>
      {err && <p className="form-error">{err}</p>}
    </section>
  );
}
