import { useEffect, useId, useState } from 'react';
import type { Cue, CueKind, CuePart } from '../../../shared/types';
import {
  fetchMediaList,
  uploadMediaFile,
  type MediaFileInfo,
} from '../api';
import { PART_LABEL } from '../format';

interface Props {
  cue: Cue;
  onSave: (cue: Cue) => void;
  onClose: () => void;
}

type MediaTypeOpt = 'video' | 'audio' | 'image' | 'none' | '';

function payloadStr(payload: Record<string, unknown>, key: string): string {
  const v = payload[key];
  return typeof v === 'string' ? v : '';
}

export function CueEditModal({ cue, onSave, onClose }: Props) {
  const fileInputId = useId();
  const [draft, setDraft] = useState<Cue>({ ...cue, payload: { ...cue.payload } });
  const [files, setFiles] = useState<MediaFileInfo[]>([]);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaOpen, setMediaOpen] = useState(() => {
    const path = payloadStr(cue.payload, 'mediaPath');
    const sub = payloadStr(cue.payload, 'subtitleText');
    const audio = payloadStr(cue.payload, 'audioDeviceId');
    return Boolean(path) || Boolean(sub.trim()) || Boolean(audio);
  });

  const mediaPath = payloadStr(draft.payload, 'mediaPath');
  const mediaType = (payloadStr(draft.payload, 'mediaType') || '') as MediaTypeOpt;
  const subtitleText = payloadStr(draft.payload, 'subtitleText');
  const audioDeviceId = payloadStr(draft.payload, 'audioDeviceId');

  const reloadFiles = async () => {
    try {
      const res = await fetchMediaList();
      setFiles(res.files);
      setMediaError(null);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void reloadFiles();
  }, []);

  const setPayload = (patch: Record<string, unknown>) => {
    setDraft((prev) => {
      const next = { ...prev.payload, ...patch };
      for (const [k, v] of Object.entries(next)) {
        if (v === '' || v === undefined || v === null) delete next[k];
      }
      return { ...prev, payload: next };
    });
  };

  const onUpload = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    setMediaBusy(true);
    setMediaError(null);
    try {
      const res = await uploadMediaFile(file);
      await reloadFiles();
      setDraft((prev) => {
        const payload: Record<string, unknown> = {
          ...prev.payload,
          mediaPath: res.file.name,
        };
        if (res.file.mediaType !== 'none') {
          payload.mediaType = res.file.mediaType;
        } else {
          delete payload.mediaType;
        }
        let part = prev.part;
        if (part === 'ALL') {
          if (res.file.mediaType === 'video' || res.file.mediaType === 'image') {
            part = 'VIDEO';
          } else if (res.file.mediaType === 'audio') {
            part = 'AUDIO';
          }
        }
        return { ...prev, part, payload };
      });
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : String(err));
    } finally {
      setMediaBusy(false);
    }
  };

  const mediaSummary = mediaPath
    ? `미디어 · ${mediaPath}`
    : subtitleText.trim()
      ? '미디어 · 자막 있음'
      : '미디어 · 자막 (선택)';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal modal-wide modal-shell">
        <header className="modal-head">
          <h3>큐 수정</h3>
          <p className="hint modal-head-hint">
            기본 정보만 고치고, 미디어·자막은 필요할 때만 펼치세요.
          </p>
        </header>

        <div className="modal-body">
          <label>
            메모 (표시 이름)
            <input
              value={draft.memo}
              onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
              placeholder="예: 오프닝 영상"
              autoFocus
            />
          </label>

          <div className="modal-grid-2">
            <label>
              대상 파트 (역할)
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
                <option value="SINGLE">SINGLE (단일)</option>
                <option value="GROUP_SYNC">GROUP_SYNC (동시)</option>
                <option value="GROUP_SEQ">GROUP_SEQ (순차)</option>
              </select>
            </label>
          </div>

          <div className="modal-grid-3">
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
              대기(초)
              <input
                type="number"
                min={0}
                step={0.1}
                value={draft.preWaitSec}
                onChange={(e) =>
                  setDraft({ ...draft, preWaitSec: Number(e.target.value) || 0 })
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
          </div>

          <label>
            예정 시각 (비우면 수동)
            <input
              value={draft.scheduledAt ?? ''}
              placeholder="2026-12-21T19:00:00+09:00"
              onChange={(e) =>
                setDraft({
                  ...draft,
                  scheduledAt: e.target.value.trim() ? e.target.value.trim() : null,
                })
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
            자동 이어가기
          </label>

          <details
            className="modal-fold"
            open={mediaOpen}
            onToggle={(e) => setMediaOpen(e.currentTarget.open)}
          >
            <summary>{mediaSummary}</summary>
            <div className="modal-fold-body">
              {files.length > 0 ? (
                <div className="media-pick-row">
                  <label className="grow">
                    라이브러리에서 고르기
                    <select
                      value={mediaPath}
                      disabled={mediaBusy}
                      onChange={(e) => {
                        const name = e.target.value;
                        const meta = files.find((f) => f.name === name);
                        setPayload({
                          mediaPath: name || undefined,
                          mediaType:
                            name && meta && meta.mediaType !== 'none'
                              ? meta.mediaType
                              : name
                                ? mediaType || undefined
                                : undefined,
                        });
                      }}
                    >
                      <option value="">없음</option>
                      {files.map((f) => (
                        <option key={f.name} value={f.name}>
                          {f.name} ({f.mediaType})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    종류
                    <select
                      value={mediaType}
                      onChange={(e) =>
                        setPayload({
                          mediaType: e.target.value || undefined,
                        })
                      }
                    >
                      <option value="">자동</option>
                      <option value="video">video</option>
                      <option value="audio">audio</option>
                      <option value="image">image</option>
                      <option value="none">none</option>
                    </select>
                  </label>
                </div>
              ) : (
                <p className="hint compact-hint">
                  라이브러리가 비어 있습니다. 파일을 올리면 이 큐에 붙습니다.
                </p>
              )}

              <div className="upload-row">
                <label className={`file-btn${mediaBusy ? ' disabled' : ''}`}>
                  {mediaBusy ? '올리는 중…' : '파일 올리기'}
                  <input
                    id={fileInputId}
                    type="file"
                    accept="video/*,audio/*,image/*"
                    disabled={mediaBusy}
                    onChange={(e) => {
                      void onUpload(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
                {files.length > 0 && (
                  <button
                    type="button"
                    className="mini"
                    disabled={mediaBusy}
                    onClick={() => void reloadFiles()}
                  >
                    목록 새로고침
                  </button>
                )}
                {mediaPath && (
                  <span className="hint mono-hint">선택: {mediaPath}</span>
                )}
              </div>

              <label>
                자막
                <textarea
                  rows={2}
                  value={subtitleText}
                  placeholder="무대·출력에 띄울 자막 (없으면 비워 두기)"
                  onChange={(e) => setPayload({ subtitleText: e.target.value })}
                />
              </label>

              <details className="modal-fold nested">
                <summary>오디오 장치 ID (보통 비움)</summary>
                <div className="modal-fold-body">
                  <label>
                    장치 ID
                    <input
                      value={audioDeviceId}
                      placeholder="비우면 기본"
                      onChange={(e) => setPayload({ audioDeviceId: e.target.value })}
                    />
                  </label>
                </div>
              </details>

              {mediaError && <p className="form-error">{mediaError}</p>}
            </div>
          </details>
        </div>

        <footer className="modal-actions modal-foot">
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
        </footer>
      </div>
    </div>
  );
}
