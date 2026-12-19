import { useEffect, useState } from 'react';
import { fetchStageQr, postMediaValidate } from '../api';

interface DisplayInfo {
  id: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
}

interface Props {
  busy: boolean;
}

export function MediaOutputPanel({ busy }: Props) {
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [issues, setIssues] = useState<
    Array<{ level: string; message: string; cueId: string }>
  >([]);
  const [qr, setQr] = useState<{ url: string; dataUrl: string } | null>(null);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDeviceId, setAudioDeviceId] = useState('');

  useEffect(() => {
    const smartq = window.smartq;
    if (smartq?.listDisplays) {
      void smartq.listDisplays().then((list) => {
        setDisplays(list);
        if (list[0]) setSelectedId(list[0].id);
      });
    }
    if (navigator.mediaDevices?.enumerateDevices) {
      void navigator.mediaDevices.enumerateDevices().then((devs) => {
        setAudioDevices(devs.filter((d) => d.kind === 'audiooutput'));
      });
    }
  }, []);

  const openOutput = () => {
    const smartq = window.smartq;
    if (smartq?.openOutputWindow && selectedId != null) {
      void smartq.openOutputWindow(selectedId);
      return;
    }
    window.open('#/output', 'smartq-output', 'noopener,noreferrer');
  };

  const validate = async () => {
    const monitors =
      selectedId != null
        ? [
            { displayId: selectedId, role: 'output' as const },
            { displayId: selectedId, role: 'controller' as const },
          ]
        : [];
    const res = await postMediaValidate(monitors);
    setIssues(res.issues);
  };

  const loadQr = async () => {
    const res = await fetchStageQr();
    setQr({ url: res.url, dataUrl: res.dataUrl });
  };

  return (
    <section className="panel-box">
      <h3>미디어 출력 · 모니터</h3>
      {displays.length > 0 ? (
        <label className="field">
          외부 모니터
          <select
            value={selectedId ?? ''}
            onChange={(e) => setSelectedId(Number(e.target.value))}
          >
            {displays.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label || `Display ${d.id}`} ({d.bounds.width}×{d.bounds.height})
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="hint">Electron에서 모니터 목록을 가져옵니다. 브라우저에서는 새 창으로 엽니다.</p>
      )}

      {audioDevices.length > 0 && (
        <label className="field">
          오디오 출력 장치
          <select
            value={audioDeviceId}
            onChange={(e) => setAudioDeviceId(e.target.value)}
          >
            <option value="">기본</option>
            {audioDevices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || d.deviceId.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="row-actions">
        <button type="button" disabled={busy} onClick={openOutput}>
          전체화면 출력 열기
        </button>
        <button type="button" disabled={busy} onClick={() => void validate()}>
          미디어 사전 검증
        </button>
        <button type="button" disabled={busy} onClick={() => void loadQr()}>
          스테이지 QR
        </button>
      </div>

      {issues.length > 0 && (
        <ul className="issue-list">
          {issues.map((iss, i) => (
            <li key={`${iss.cueId}-${i}`} className={iss.level}>
              {iss.message}
            </li>
          ))}
        </ul>
      )}
      {issues.length === 0 && <p className="hint">검증 결과 없음 (실행 후 표시)</p>}

      {qr && (
        <div className="qr-box">
          <img src={qr.dataUrl} alt="스테이지 QR" width={140} height={140} />
          <a href={qr.url} target="_blank" rel="noreferrer">
            {qr.url}
          </a>
        </div>
      )}
    </section>
  );
}
