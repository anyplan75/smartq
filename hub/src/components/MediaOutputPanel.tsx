import { useCallback, useEffect, useState } from 'react';
import {
  deleteMediaFile,
  fetchMediaList,
  fetchStageQr,
  postMediaValidate,
  uploadMediaFile,
  type MediaFileInfo,
} from '../api';

interface DisplayInfo {
  id: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
}

interface Props {
  busy: boolean;
}

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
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
  const [files, setFiles] = useState<MediaFileInfo[]>([]);
  const [libBusy, setLibBusy] = useState(false);
  const [libError, setLibError] = useState<string | null>(null);

  const reloadLibrary = useCallback(async () => {
    try {
      const res = await fetchMediaList();
      setFiles(res.files);
      setLibError(null);
    } catch (err) {
      setLibError(err instanceof Error ? err.message : String(err));
    }
  }, []);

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
    void reloadLibrary();
  }, [reloadLibrary]);

  const openOutput = () => {
    const smartq = window.smartq;
    if (smartq?.openOutputWindow && selectedId != null) {
      void smartq.openOutputWindow(selectedId);
      return;
    }
    const url = new URL(window.location.href);
    url.hash = '/output';
    const opened = window.open(url.toString(), 'smartq-output', 'noopener,noreferrer');
    if (!opened) window.location.hash = '/output';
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

  const onUpload = async (list: FileList | null) => {
    const file = list?.[0];
    if (!file) return;
    setLibBusy(true);
    setLibError(null);
    try {
      await uploadMediaFile(file);
      await reloadLibrary();
    } catch (err) {
      setLibError(err instanceof Error ? err.message : String(err));
    } finally {
      setLibBusy(false);
    }
  };

  const onDeleteFile = async (name: string) => {
    if (!window.confirm(`미디어 파일 「${name}」을(를) 삭제할까요?`)) return;
    setLibBusy(true);
    try {
      await deleteMediaFile(name);
      await reloadLibrary();
    } catch (err) {
      setLibError(err instanceof Error ? err.message : String(err));
    } finally {
      setLibBusy(false);
    }
  };

  return (
    <section className="panel-box">
      <h3>미디어 라이브러리 · 출력</h3>
      <p className="hint">
        영상·음성·이미지를 올리면 큐 「수정」에서 붙일 수 있습니다. AI 키는 필요 없습니다.
      </p>

      <div className="media-lib">
        <div className="row-actions">
          <label className={`file-btn${busy || libBusy ? ' disabled' : ''}`}>
            {libBusy ? '올리는 중…' : '파일 올리기'}
            <input
              type="file"
              accept="video/*,audio/*,image/*"
              disabled={busy || libBusy}
              onChange={(e) => {
                void onUpload(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy || libBusy}
            onClick={() => void reloadLibrary()}
          >
            목록 새로고침
          </button>
        </div>
        {libError && <p className="form-error">{libError}</p>}
        {files.length === 0 ? (
          <p className="hint">아직 파일이 없습니다. 「파일 올리기」로 선택하세요 (오프라인·키 불필요).</p>
        ) : (
          <ul className="media-file-list">
            {files.map((f) => (
              <li key={f.name}>
                <span className="media-file-name" title={f.name}>
                  {f.name}
                </span>
                <span className="media-file-meta">
                  {f.mediaType} · {formatSize(f.size)}
                </span>
                <button
                  type="button"
                  className="mini danger-text"
                  disabled={busy || libBusy}
                  onClick={() => void onDeleteFile(f.name)}
                >
                  삭제
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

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
        <p className="hint">
          Electron에서 모니터 목록을 가져옵니다. 브라우저에서는 새 창으로 엽니다.
        </p>
      )}

      {audioDevices.length > 0 && (
        <label className="field">
          오디오 출력 장치 (참고용 — 큐 수정에서 장치 ID를 넣을 수 있음)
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
      {audioDeviceId && (
        <p className="hint mono-hint">선택 ID: {audioDeviceId}</p>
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
      {issues.length === 0 && (
        <p className="hint">검증 결과 없음 (실행 후 표시)</p>
      )}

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
