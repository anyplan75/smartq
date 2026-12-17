/** 시간·표시 포맷 유틸 */

export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('ko-KR', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** 초 → +MM:SS / -MM:SS */
export function formatSignedMMSS(totalSec: number | null): string {
  if (totalSec === null || Number.isNaN(totalSec)) return '--:--';
  const sign = totalSec >= 0 ? '+' : '-';
  const abs = Math.abs(Math.round(totalSec));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return `${sign}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatMMSS(totalSec: number): string {
  const abs = Math.max(0, Math.round(totalSec));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PART_LABEL: Record<string, string> = {
  ALL: '전체',
  LIGHTING: '조명',
  AUDIO: '음향',
  VIDEO: '영상',
  INTERCOM: '인터컴',
  SUBTITLE: '자막',
};
