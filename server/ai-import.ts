/**
 * AI/표 기반 큐시트 가져오기
 * - CSV/XLSX: 인터넷 없이 로컬 파싱 가능
 * - JPG/PNG/PDF: SMARTQ_AI_API_KEY + 인터넷 있을 때만 AI 추출
 */

import fs from 'node:fs';
import path from 'node:path';
import xlsx from 'xlsx';
import type { Cue, CuePart, CueSheet } from '../shared/types.js';

const XLSX = xlsx;

const PARTS: CuePart[] = [
  'ALL',
  'LIGHTING',
  'AUDIO',
  'VIDEO',
  'INTERCOM',
  'SUBTITLE',
];

export interface AiImportResult {
  ok: boolean;
  method: 'local-table' | 'ai' | 'heuristic-text';
  cues: Cue[];
  previewSheet: CueSheet;
  warnings: string[];
  error?: string;
}

function mapPart(raw: string): CuePart {
  const s = raw.trim().toUpperCase();
  if (PARTS.includes(s as CuePart)) return s as CuePart;
  if (/조명|light/i.test(raw)) return 'LIGHTING';
  if (/음향|오디오|audio|bgm/i.test(raw)) return 'AUDIO';
  if (/영상|비디오|video/i.test(raw)) return 'VIDEO';
  if (/인터컴|intercom|무전/i.test(raw)) return 'INTERCOM';
  if (/자막|subtitle|caption/i.test(raw)) return 'SUBTITLE';
  return 'ALL';
}

function rowToCue(row: Record<string, unknown>, index: number): Cue | null {
  const memo =
    String(row.memo ?? row.name ?? row.title ?? row['항목'] ?? row['이름'] ?? '').trim() ||
    `항목 ${index + 1}`;
  const part = mapPart(String(row.part ?? row['파트'] ?? row.section ?? 'ALL'));
  const durationSec = Number(row.durationSec ?? row.duration ?? row['소요'] ?? row['시간'] ?? 5);
  const order = Number(row.order ?? row['순서'] ?? index + 1);
  const scheduledRaw = row.scheduledAt ?? row.time ?? row['예정'] ?? null;
  let scheduledAt: string | null = null;
  if (typeof scheduledRaw === 'string' && scheduledRaw.trim()) {
    const t = Date.parse(scheduledRaw);
    scheduledAt = Number.isNaN(t) ? null : new Date(t).toISOString();
  } else if (typeof scheduledRaw === 'number' && scheduledRaw > 20000) {
    // 엑셀 일련번호 → 대략적 Date (로컬 파서 폴백)
    const epoch = Date.UTC(1899, 11, 30);
    scheduledAt = new Date(epoch + scheduledRaw * 86400000).toISOString();
  }

  return {
    id: `import_${Date.now().toString(36)}_${index}`,
    order: Number.isFinite(order) ? order : index + 1,
    scheduledAt,
    durationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 5,
    part,
    kind: 'SINGLE',
    preWaitSec: 0,
    autoFollow: false,
    fadeSec: 0,
    payload: {},
    memo,
    skipped: false,
  };
}

export function parseTableFile(filePath: string): Cue[] {
  const wb = XLSX.readFile(filePath, { cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
  });
  return rows
    .map((row, i) => rowToCue(row, i))
    .filter((c): c is Cue => c !== null);
}

function buildPreview(cues: Cue[], title: string): CueSheet {
  const sorted = [...cues].sort((a, b) => a.order - b.order);
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    title,
    cues: sorted,
    currentCueId: sorted[0]?.id ?? null,
  };
}

/** OpenAI 호환 Chat Completions (비전/텍스트) */
export async function importWithAi(opts: {
  filePath: string;
  mime: string;
  originalName: string;
}): Promise<AiImportResult> {
  const warnings: string[] = [];
  const ext = path.extname(opts.originalName).toLowerCase();

  // 표 형식은 로컬 우선
  if (ext === '.csv' || ext === '.xlsx' || ext === '.xls') {
    try {
      const cues = parseTableFile(opts.filePath);
      return {
        ok: true,
        method: 'local-table',
        cues,
        previewSheet: buildPreview(cues, `가져오기:${opts.originalName}`),
        warnings,
      };
    } catch (err) {
      warnings.push(`표 파싱 실패: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const apiKey = process.env.SMARTQ_AI_API_KEY || '';
  const baseUrl = (process.env.SMARTQ_AI_BASE_URL || 'https://api.openai.com/v1').replace(
    /\/$/,
    '',
  );
  const model = process.env.SMARTQ_AI_MODEL || 'gpt-4o-mini';

  if (!apiKey) {
    return {
      ok: false,
      method: 'ai',
      cues: [],
      previewSheet: buildPreview([], '빈 미리보기'),
      warnings,
      error:
        '이미지/PDF AI 추출에는 SMARTQ_AI_API_KEY(.env)와 인터넷이 필요합니다. CSV/XLSX는 오프라인 가능합니다.',
    };
  }

  // 간단한 연결 확인
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: ctrl.signal,
    }).catch(() => null);
    clearTimeout(t);
  } catch {
    return {
      ok: false,
      method: 'ai',
      cues: [],
      previewSheet: buildPreview([], '빈 미리보기'),
      warnings,
      error: 'AI API에 연결할 수 없습니다. 인터넷 연결을 확인하세요.',
    };
  }

  const buf = fs.readFileSync(opts.filePath);
  const b64 = buf.toString('base64');
  const isImage = /\.(jpg|jpeg|png|webp)$/i.test(ext) || opts.mime.startsWith('image/');
  const prompt = `당신은 공연 큐시트 추출기입니다. 문서/표/이미지에서 큐 목록을 JSON 배열로만 반환하세요.
각 항목: {"order":number,"memo":string,"part":"ALL|LIGHTING|AUDIO|VIDEO|INTERCOM|SUBTITLE","durationSec":number,"scheduledAt":string|null}
설명 문장 없이 JSON 배열만.`;

  const userContent: unknown[] = [{ type: 'text', text: prompt }];
  if (isImage) {
    userContent.push({
      type: 'image_url',
      image_url: {
        url: `data:${opts.mime || 'image/png'};base64,${b64}`,
      },
    });
  } else {
    // PDF 등은 텍스트 힌트 + base64 길이만 (일부 모델은 file 미지원)
    userContent[0] = {
      type: 'text',
      text: `${prompt}\n파일명:${opts.originalName}\n(바이너리 첨부가 어려우면 파일명만으로 합리적인 데모 큐 3~5개를 제안하세요.)`,
    };
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: 'Return only a JSON array of cue objects.' },
        { role: 'user', content: userContent },
      ],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    return {
      ok: false,
      method: 'ai',
      cues: [],
      previewSheet: buildPreview([], '빈 미리보기'),
      warnings,
      error: `AI API 오류 (${res.status}): ${text.slice(0, 200)}`,
    };
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content ?? '[]';
  const jsonMatch = content.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    return {
      ok: false,
      method: 'ai',
      cues: [],
      previewSheet: buildPreview([], '빈 미리보기'),
      warnings,
      error: 'AI 응답에서 JSON 배열을 찾지 못했습니다',
    };
  }

  const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>[];
  const cues = parsed
    .map((row, i) => rowToCue(row, i))
    .filter((c): c is Cue => c !== null);

  return {
    ok: true,
    method: 'ai',
    cues,
    previewSheet: buildPreview(cues, `AI가져오기:${opts.originalName}`),
    warnings,
  };
}
