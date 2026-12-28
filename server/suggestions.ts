/**
 * 외부 감지 신호로 받은 "제안"을 한 장만 들고 있는 보관함
 * - 큐를 움직이는 기능이 없습니다. 사람이 GO를 눌러야 진행됩니다.
 * - 만료, 중복, 무시, 큐가 바뀐 경우를 여기서 정리합니다.
 */

import { createMsgId } from '../shared/protocol.js';
import type { CueSuggestion } from '../shared/types.js';

/** 제안으로 받을 수 있는 신호. 하울링·비상 같은 문제 신호는 일부러 넣지 않았습니다. */
const SIGNAL_LABELS: Record<string, string> = {
  STAGE_BLACKOUT: '무대 암전',
  STAGE_LIGHT_ON: '무대 조명 켜짐',
  MOTION_ENTER: '무대 등장',
  SONG_END_SILENCE: '곡 종료',
  APPLAUSE_SURGE: '박수 커짐',
};

const DEFAULT_TTL_SEC = 10;
/** 무시를 누른 신호를 다시 띄우지 않는 시간 */
const DISMISS_MUTE_MS = 10_000;
const MAX_SEEN_EVENTS = 200;

export type SuggestionRejectReason =
  | 'DUPLICATE'
  | 'DISMISSED'
  | 'CUE_JUST_CHANGED'
  | 'NO_NEXT_CUE';

export type SuggestionResult =
  | { accepted: true; suggestion: CueSuggestion }
  | { accepted: false; reason: SuggestionRejectReason };

export interface SuggestionInput {
  eventId: string;
  code: string;
  message: string;
}

/** 요청 본문 검사. 잘못된 값이면 예외를 던집니다. */
export function parseSuggestionInput(raw: unknown): SuggestionInput {
  const body = (raw ?? {}) as Record<string, unknown>;
  const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!eventId || eventId.length > 100) {
    throw new Error('eventId(1~100자)가 필요합니다');
  }
  if (!Object.hasOwn(SIGNAL_LABELS, code)) {
    throw new Error('제안으로 받을 수 없는 신호입니다');
  }
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 80) : '';
  return { eventId, code, message };
}

export function readSuggestionTtlSec(raw: string | undefined): number {
  const sec = Number(raw);
  if (!raw?.trim() || !Number.isFinite(sec)) return DEFAULT_TTL_SEC;
  return Math.min(60, Math.max(3, sec));
}

export class SuggestionBoard {
  private current: CueSuggestion | null = null;
  private quietUntil = 0;
  private readonly seenEvents = new Set<string>();
  private readonly mutedUntil = new Map<string, number>();

  constructor(private readonly ttlSec: number = DEFAULT_TTL_SEC) {}

  /** cueId: 지금 GO를 누르면 나갈 큐. 없으면 제안을 띄우지 않습니다. */
  offer(input: SuggestionInput, cueId: string | null, now = Date.now()): SuggestionResult {
    if (this.seenEvents.has(input.eventId)) return { accepted: false, reason: 'DUPLICATE' };
    this.remember(input.eventId);

    if (now < this.quietUntil) return { accepted: false, reason: 'CUE_JUST_CHANGED' };
    if (!cueId) return { accepted: false, reason: 'NO_NEXT_CUE' };
    if (now < (this.mutedUntil.get(input.code) ?? 0)) {
      return { accepted: false, reason: 'DISMISSED' };
    }
    if (this.visible(cueId, now)?.code === input.code) {
      return { accepted: false, reason: 'DUPLICATE' };
    }

    this.current = {
      id: createMsgId('sug'),
      code: input.code,
      label: SIGNAL_LABELS[input.code],
      message: input.message,
      cueId,
      createdAt: now,
      expiresAt: now + this.ttlSec * 1000,
    };
    return { accepted: true, suggestion: { ...this.current } };
  }

  /** 지금 보여 줄 제안. 만료됐거나 제안 뒤에 큐가 바뀌었으면 버립니다. */
  visible(cueId: string | null, now = Date.now()): CueSuggestion | null {
    if (this.current && (now >= this.current.expiresAt || this.current.cueId !== cueId)) {
      this.current = null;
    }
    return this.current ? { ...this.current } : null;
  }

  /** 화면에 있던 그 제안만 지웁니다. 그사이 새 제안으로 바뀌었으면 건드리지 않습니다. */
  dismiss(id: string, now = Date.now()): boolean {
    if (this.current?.id !== id) return false;
    this.mutedUntil.set(this.current.code, now + DISMISS_MUTE_MS);
    this.current = null;
    return true;
  }

  /**
   * 큐가 바뀌었을 때 부릅니다. quietMs 동안은 새 제안도 받지 않습니다.
   * 방금 나간 큐가 만든 암전·조명 변화를 다시 "다음 큐로" 제안하는 일을 막습니다.
   */
  clear(quietMs = 0, now = Date.now()): void {
    this.current = null;
    this.quietUntil = Math.max(this.quietUntil, now + quietMs);
  }

  private remember(eventId: string): void {
    this.seenEvents.add(eventId);
    if (this.seenEvents.size > MAX_SEEN_EVENTS) {
      const oldest = this.seenEvents.values().next().value;
      if (oldest !== undefined) this.seenEvents.delete(oldest);
    }
  }
}
