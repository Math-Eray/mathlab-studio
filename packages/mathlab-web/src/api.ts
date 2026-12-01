import { useCallback, useEffect, useRef, useState } from 'react';

export async function api<T = any>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    method: init?.method ?? (init?.json !== undefined ? 'POST' : 'GET'),
    headers: { ...(init?.json !== undefined || (init?.method && init.method !== 'GET') ? { 'content-type': 'application/json' } : {}), ...(init?.headers ?? {}) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.method && init.method !== 'GET' ? '{}' : undefined,
  });
  const text = await res.text();
  const isJson = (res.headers.get('content-type') ?? '').includes('json');
  const data = isJson && text ? JSON.parse(text) : text;
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : JSON.stringify(data?.error ?? res.statusText));
  return data as T;
}

/** Poll + refresh-on-demand JSON resource. */
export function useResource<T>(path: string | null, intervalMs = 0): { data: T | undefined; error?: string; reload: () => void; loading: boolean } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const tick = useRef(0);
  const reload = useCallback(() => {
    if (!path) return;
    const t = ++tick.current; setLoading(true);
    api<T>(path).then((d) => { if (t === tick.current) { setData(d); setError(undefined); } }, (e) => { if (t === tick.current) setError((e as Error).message); }).finally(() => setLoading(false));
  }, [path]);
  useEffect(() => { reload(); if (!intervalMs || !path) return; const h = setInterval(reload, intervalMs); return () => clearInterval(h); }, [reload, intervalMs, path]);
  return { data, error, reload, loading };
}

export interface LiveEvent { seq: number; type: string; node?: string | null; ts: string; payload: any }
export interface AgentEvent { researchId: string; node: string; slot: string; event: { type: string; text?: string; sessionId?: string; model?: string; status?: any; message?: string } }

/** Server-sent events for one research: replays history, then streams. */
export function useResearchStream(id: string | null): { events: LiveEvent[]; agent: Record<string, AgentEvent[]>; connected: boolean } {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [agent, setAgent] = useState<Record<string, AgentEvent[]>>({});
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!id) return;
    setEvents([]); setAgent({});
    const es = new EventSource(`/api/v1/research/${id}/events/stream`);
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener('event', (m) => { const e = JSON.parse((m as MessageEvent).data) as LiveEvent; setEvents((prev) => (prev.length && prev[prev.length - 1]!.seq >= e.seq ? prev : [...prev.slice(-3000), e])); });
    es.addEventListener('agent', (m) => { const e = JSON.parse((m as MessageEvent).data) as AgentEvent; setAgent((prev) => ({ ...prev, [e.slot]: [...(prev[e.slot] ?? []).slice(-60), e] })); });
    return () => es.close();
  }, [id]);
  return { events, agent, connected };
}

export const STATE_TONE: Record<string, 'ok' | 'run' | 'warn' | 'bad' | 'idle'> = {
  COMPLETED: 'ok', READY_FOR_EXPORT: 'ok', PARTIAL_RESULT: 'warn', STAGNATED: 'warn', BUDGET_EXCEEDED: 'warn', REFUTED: 'bad', FAILED: 'bad',
  PAUSED: 'warn', WAITING_FOR_HUMAN: 'warn', WAITING_FOR_LITERATURE: 'warn', CREATED: 'idle',
};
export const toneOf = (state: string) => STATE_TONE[state] ?? 'run';
export const fmtTime = (iso?: string | null) => { if (!iso) return '—'; const d = new Date(iso); const today = d.toDateString() === new Date().toDateString(); return today ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-CA'); };
export const fmtNum = (n?: number | null) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
