import { performance } from 'node:perf_hooks';

/**
 * 기기들이 맞추는 허브 시각(ms). 컴퓨터 시계를 고쳐도 건너뛰지 않습니다.
 *
 * 컴퓨터 시계(Date.now)와 하루에 몇 초씩 벌어지므로 둘을 빼거나 비교하면 안 됩니다.
 * 화면에 보일 시각과 남은 시간은 Date.now를 씁니다.
 */
export function hubNow(): number {
  return Math.floor(performance.timeOrigin + performance.now());
}
