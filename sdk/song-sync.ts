/**
 * 스마트 스코어의 박에 맞춰 움직이기 위한 계산.
 * 시계 맞추기(HubClock), 곡 위치와 박 계산(SongFollower), 예약(SongSync)으로 나뉩니다.
 */

import type { SongMapMessage, SongStateMessage } from '../shared/protocol.js';

export type SongMap = Omit<SongMapMessage, 'msgId' | 'sentAt' | 'clientId'>;
export type SongState = Omit<SongStateMessage, 'msgId' | 'sentAt' | 'clientId'>;

/** 이 기기의 시각(ms). 컴퓨터 시계를 고쳐도 건너뛰지 않습니다. */
export function localNow(): number {
  return performance.timeOrigin + performance.now();
}

/** 시계는 저마다 빠르기가 조금씩 달라 이보다 오래된 측정은 버립니다. */
const KEEP_MS = 40_000;
const CLOCK_SLACK_MS = 2;
/** 허브는 1ms 아래를 버린 값을 주므로 평균만큼 되돌립니다. */
const HUB_ROUNDING_MS = 0.5;

/** 이 기기의 시각과 허브 시각의 차이를 잽니다. */
export class HubClock {
  private samples: { offset: number; trip: number; takenAt: number }[] = [];

  /** 허브 시각 = 이 기기의 시각 + offsetMs. 가장 빨리 오간 답이 가장 정확합니다. */
  get offsetMs(): number {
    return this.best()?.offset ?? 0;
  }

  /** 허브 시계가 앞의 측정과 맞을 수 없게 바뀌었으면 바뀐 만큼을, 아니면 0을 돌려줍니다. */
  add(sentMs: number, hubMs: number, receivedMs: number): number {
    const offset = hubMs + HUB_ROUNDING_MS - (sentMs + receivedMs) / 2;
    const trip = Math.max(0, receivedMs - sentMs);
    const best = this.best();
    let jump = 0;
    if (best && Math.abs(offset - best.offset) > (trip + best.trip) / 2 + CLOCK_SLACK_MS) {
      jump = offset - best.offset;
      this.samples = [];
    }
    this.samples = this.samples.filter((sample) => receivedMs - sample.takenAt < KEEP_MS);
    this.samples.push({ offset, trip, takenAt: receivedMs });
    return jump;
  }

  private best() {
    let best = this.samples[0];
    for (const sample of this.samples) if (sample.trip <= best.trip) best = sample;
    return best as (typeof this.samples)[number] | undefined;
  }
}

/** 제품마다 정하는 값 */
export interface SongTiming {
  /** 먼저 움직일 박 수. 정박 제품은 0 */
  leadBeats: number;
  /** 명령을 내린 뒤 실제로 바뀌기까지 걸리는 시간 */
  delayMs: number;
}

export const ON_BEAT: SongTiming = { leadBeats: 0, delayMs: 0 };

export class SongFollower {
  map: SongMap | null = null;
  state: SongState | null = null;

  /** 표와 상태가 같은 곡, 같은 판일 때만 계산합니다. */
  get ready(): boolean {
    const { map, state } = this;
    return (
      map !== null &&
      state !== null &&
      map.beats.length >= 2 &&
      map.songId === state.songId &&
      map.mapVersion === state.mapVersion
    );
  }

  /** 허브 시각 hubMs에 울리는 곡의 위치(초) */
  positionAt(hubMs: number): number {
    const { playing, hubTimeMs, positionSec, rate, loop } = this.state!;
    if (!playing) return positionSec;
    const position = positionSec + (Math.max(0, hubMs - hubTimeMs) / 1000) * rate;
    if (!loop || position < loop.endSec) return position;
    return loop.startSec + ((position - loop.startSec) % (loop.endSec - loop.startSec));
  }

  /** 지금 보여 줄 박의 순서(0부터, 박 사이는 소수). 옮긴 직후에도 이 값으로 바로 맞춥니다. */
  beatNow(hubMs: number, { leadBeats, delayMs }: SongTiming): number {
    const beat = this.beatAt(this.positionAt(hubMs + delayMs)) + leadBeats;
    const { loop } = this.state!;
    const end = loop ? this.beatAt(loop.endSec) : Infinity;
    return beat < end ? beat : this.beatAt(loop!.startSec) + (beat - end);
  }

  /**
   * 곡의 targetSec에 맞춘 일을 실행할 허브 시각. afterMs 뒤로 그런 때가 없으면 null.
   * 재생을 시작하거나 옮긴 자리보다 앞의 일을 빼려면 afterMs에 startMs를 넣습니다.
   */
  fireMs(targetSec: number, { leadBeats, delayMs }: SongTiming, afterMs: number): number | null {
    const { playing, hubTimeMs, positionSec, rate, loop } = this.state!;
    if (!playing) return null;
    let early = leadBeats ? this.timeAt(this.beatAt(targetSec) - leadBeats) : targetSec;
    if (loop) {
      if (targetSec < loop.startSec || targetSec >= loop.endSec) return null;
      // 되풀이하는 구간의 처음보다 먼저 움직일 일은 앞 바퀴의 끝에서 합니다.
      if (early < loop.startSec) {
        const before = this.beatAt(loop.startSec) - (this.beatAt(targetSec) - leadBeats);
        early = this.timeAt(this.beatAt(loop.endSec) - before);
      }
    }
    let at = hubTimeMs + ((early - positionSec) * 1000) / rate - delayMs;
    if (at >= afterMs) return at;
    if (!loop) return null;
    const lap = ((loop.endSec - loop.startSec) * 1000) / rate;
    at += Math.ceil((afterMs - at) / lap) * lap;
    return at;
  }

  /** 기준점의 곡 위치에 맞춘 일을 실행할 허브 시각 */
  startMs({ delayMs }: SongTiming): number {
    return this.state ? this.state.hubTimeMs - delayMs : -Infinity;
  }

  /** 곡 위치(초)를 박의 순서로 바꿉니다. 양 끝 바깥은 가까운 박의 빠르기로 이어 갑니다. */
  beatAt(sec: number): number {
    const { beats } = this.map!;
    let index = 0;
    while (index < beats.length - 2 && beats[index + 1].timeSec <= sec) index++;
    const from = beats[index].timeSec;
    return index + (sec - from) / (beats[index + 1].timeSec - from);
  }

  timeAt(beat: number): number {
    const { beats } = this.map!;
    const index = Math.min(Math.max(Math.floor(beat), 0), beats.length - 2);
    const from = beats[index].timeSec;
    return from + (beat - index) * (beats[index + 1].timeSec - from);
  }
}

/**
 * - map: 새 박 표. 곡이 바뀌었거나 박자를 고쳤습니다
 * - moved: 재생, 멈춤, 이동, 곡 변경. 새 위치의 모습으로 바로 바꿀 때입니다
 * - state: 하던 재생이 그대로 이어집니다
 * - lost: 6초 동안 소식이 없습니다. 계산과 예약은 곡 끝까지 이어집니다
 */
export type SongNews = 'map' | 'moved' | 'state' | 'lost';

/** 실행할 때 알려 주는 값 */
export interface SongFire {
  targetSec: number;
  /** 실행하기로 한 허브 시각 */
  hubMs: number;
  /** 실제로 늦은 시간(ms) */
  lateMs: number;
}

interface Plan {
  targets: number[];
  timing: SongTiming;
  run: (fire: SongFire) => void;
  /** 이 허브 시각부터 할 일을 찾습니다 */
  from: number;
  fired: Map<number, number>;
  timer?: ReturnType<typeof setTimeout>;
}

const LOST_MS = 6000;
/** 새 기준점의 위치가 하던 재생과 이보다 다르면 이동한 것으로 봅니다. */
const MOVE_SEC = 0.05;
/** 새 기준점은 몇 ms씩 달라집니다. 그 틈에 놓치거나 두 번 하지 않게 하는 여유입니다. */
const SLIP_MS = 50;
const REPEAT_MS = 250;
/** 이동 소식이 오는 동안 지나간 일까지는 실행합니다. */
const MOVE_GRACE_MS = 100;
const LONGEST_WAIT_MS = 500;

/** 곡 소식을 받아 계산하고, 정한 때에 일을 실행합니다. 허브가 끊겨도 스스로 이어 갑니다. */
export class SongSync {
  readonly follower = new SongFollower();
  /** 소식이 6초 넘게 없음 */
  lost = false;
  onNews: ((news: SongNews) => void) | null = null;

  private readonly plans = new Set<Plan>();
  private lostTimer: ReturnType<typeof setTimeout> | undefined;
  private movedAt = -Infinity;

  constructor(private readonly hubNow: () => number) {}

  receive(message: SongMap | SongState): void {
    this.lost = false;
    clearTimeout(this.lostTimer);
    this.lostTimer = setTimeout(() => {
      this.lost = true;
      this.onNews?.('lost');
    }, LOST_MS);

    let news: SongNews = 'map';
    if (message.type === 'SONG_MAP') {
      this.follower.map = message;
    } else {
      news = this.continues(message) ? 'state' : 'moved';
      this.follower.state = message;
      if (news === 'moved') {
        this.movedAt = this.hubNow();
        for (const plan of this.plans) {
          plan.from = this.firstMs(plan.timing);
          plan.fired.clear();
        }
      }
    }
    this.rearm();
    this.onNews?.(news);
  }

  /** 지금 울리는 곡의 위치(초). 곡 소식이 아직 없으면 null */
  position(): number | null {
    return this.follower.ready ? this.follower.positionAt(this.hubNow()) : null;
  }

  /** 지금 보여 줄 박의 순서. 곡 소식이 아직 없으면 null */
  beat(timing: SongTiming = ON_BEAT): number | null {
    return this.follower.ready ? this.follower.beatNow(this.hubNow(), timing) : null;
  }

  /**
   * 곡의 정한 위치(초)마다 run을 부릅니다. 이동해서 건너뛴 위치는 부르지 않습니다.
   * 돌려받은 함수를 부르면 그만둡니다.
   */
  schedule(targets: number[], timing: SongTiming, run: Plan['run']): () => void {
    const plan: Plan = {
      targets: [...new Set(targets)],
      timing,
      run,
      from: this.firstMs(timing),
      fired: new Map(),
    };
    this.plans.add(plan);
    this.arm(plan);
    return () => {
      this.plans.delete(plan);
      clearTimeout(plan.timer);
    };
  }

  /** 허브가 다시 켜져 시계가 바뀌었을 때, 하던 재생이 튀지 않게 기준을 옮깁니다. */
  shift(jumpMs: number): void {
    const { state } = this.follower;
    if (state) this.follower.state = { ...state, hubTimeMs: state.hubTimeMs + jumpMs };
    for (const plan of this.plans) {
      plan.from += jumpMs;
      for (const [target, at] of plan.fired) plan.fired.set(target, at + jumpMs);
    }
    this.rearm();
  }

  /** 가진 곡을 잊고 예약을 멈춥니다. */
  clear(): void {
    clearTimeout(this.lostTimer);
    this.lost = false;
    this.follower.map = null;
    this.follower.state = null;
    this.rearm();
  }

  /** 막 이동했으면 옮긴 자리의 일부터, 아니면 지금부터 찾습니다. */
  private firstMs(timing: SongTiming): number {
    const now = this.hubNow();
    const moving = now - this.movedAt < MOVE_GRACE_MS;
    return Math.max(moving ? this.movedAt - MOVE_GRACE_MS : now, this.follower.startMs(timing));
  }

  private continues(next: SongState): boolean {
    const before = this.follower.state;
    if (!before || before.songId !== next.songId || before.playing !== next.playing) return false;
    let gap = Math.abs(this.follower.positionAt(next.hubTimeMs) - next.positionSec);
    const { loop } = next;
    // 반복하는 곳의 끝과 처음은 이어진 자리입니다.
    if (loop) gap = Math.min(gap, Math.abs(loop.endSec - loop.startSec - gap));
    return gap < MOVE_SEC;
  }

  private rearm(): void {
    for (const plan of this.plans) this.arm(plan);
  }

  private arm(plan: Plan): void {
    clearTimeout(plan.timer);
    while (this.plans.has(plan)) {
      const next = this.nextFire(plan);
      if (!next) return;
      const wait = next.hubMs - this.hubNow();
      if (wait > 0) {
        plan.timer = setTimeout(() => this.arm(plan), Math.min(wait, LONGEST_WAIT_MS));
        return;
      }
      plan.from = next.hubMs - SLIP_MS;
      plan.fired.set(next.targetSec, next.hubMs);
      plan.run({ ...next, lateMs: -wait });
    }
  }

  private nextFire({ targets, timing, from, fired }: Plan): Omit<SongFire, 'lateMs'> | null {
    if (!this.follower.ready) return null;
    let next: Omit<SongFire, 'lateMs'> | null = null;
    for (const targetSec of targets) {
      const last = fired.get(targetSec);
      const after = last === undefined ? from : last + REPEAT_MS;
      const hubMs = this.follower.fireMs(targetSec, timing, after);
      if (hubMs !== null && (!next || hubMs < next.hubMs)) next = { targetSec, hubMs };
    }
    return next;
  }
}
