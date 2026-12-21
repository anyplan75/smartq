import { useEffect, useState } from 'react';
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
  const [draft, setDraft] = useState<Cue>({ ...cue, payload: { ...cue.payload } });
  const [files, setFiles] = useState<MediaFileInfo[]>([]);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const mediaPath = payloadStr(draft.payload, 'mediaPath');
  const mediaType = (payloadStr(draft.payload, 'mediaType') || '') as MediaTypeOpt;
  const subtitleText = payloadStr(draft.payload, 'subtitleText');
  const audioDeviceId = payloadStr(draft.payload, 'audioDeviceId');

  const reloadFiles = async () => {
    try {
      const res = await fetchMediaList();
      setFiles(res.files);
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

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal modal-wide">
        <h3>큐 수정</h3>

        <label>
          메모 (표시 이름)
          <input
            value={draft.memo}
            onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
            placeholder="예: 오프닝 영상"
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
            대기 preWait(초)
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
          예정 시각 (ISO, 비우면 수동 큐)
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
          자동 이어가기 (autoFollow)
        </label>

        <fieldset className="modal-fieldset">
          <legend>미디어 · 자막 (이 큐가 틀 내용)</legend>
          <p className="hint">
            GO 시 출력 창(`#/output`)이 <code>mediaPath</code> 파일을 재생합니다.
            파트 클라이언트는 위 「대상 파트」와 같은 역할로 연결된 기기에만 전달됩니다.
          </p>

          <label>
            미디어 파일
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

          <div className="modal-grid-2">
            <label>
              미디어 종류
              <select
                value={mediaType}
                onChange={(e) =>
                  setPayload({
                    mediaType: e.target.value || undefined,
                  })
                }
              >
                <option value="">자동/없음</option>
                <option value="video">video</option>
                <option value="audio">audio</option>
                <option value="image">image</option>
                <option value="none">none</option>
              </select>
            </label>
            <label>
              파일 올리기
              <input
                type="file"
                accept="video/*,audio/*,image/*"
                disabled={mediaBusy}
                onChange={(e) => void onUpload(e.target.files)}
              />
            </label>
          </div>

          <label>
            자막 텍스트 (SUBTITLE / 출력 자막)
            <textarea
              rows={2}
              value={subtitleText}
              placeholder="무대·출력에 띄울 자막"
              onChange={(e) => setPayload({ subtitleText: e.target.value })}
            />
          </label>

          <label>
            오디오 장치 ID (선택, Electron 출력)
            <input
              value={audioDeviceId}
              placeholder="비우면 기본 장치"
              onChange={(e) => setPayload({ audioDeviceId: e.target.value })}
            />
          </label>

          {mediaError && <p className="form-error">{mediaError}</p>}
        </fieldset>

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
