import type { HubStatus } from '../../shared/types';

const token = import.meta.env.VITE_SMARTQ_HUB_TOKEN as string | undefined;

function headers(): HeadersInit {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h['x-smartq-token'] = token;
  return h;
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || res.statusText);
  }
  return res.json() as Promise<T>;
}

export async function fetchStatus(): Promise<HubStatus> {
  return parse<HubStatus>(await fetch('/api/status', { headers: headers() }));
}

export async function postGo(cueId?: string): Promise<unknown> {
  return parse(
    await fetch('/api/go', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(cueId ? { cueId } : {}),
    }),
  );
}

export async function postPrev(): Promise<unknown> {
  return parse(await fetch('/api/prev', { method: 'POST', headers: headers() }));
}

export async function postPanic(reason = 'hub-ui'): Promise<unknown> {
  return parse(
    await fetch('/api/panic', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ reason }),
    }),
  );
}

export async function postGoto(cueId: string): Promise<unknown> {
  return parse(
    await fetch(`/api/goto/${encodeURIComponent(cueId)}`, {
      method: 'POST',
      headers: headers(),
    }),
  );
}
