/** Polls the inbox for Muse replies to pending email handoffs and resumes research when all are answered. */
import type { ResearchEngine } from '../engine/orchestrator.ts';
import { MuseEmailProvider } from '../providers/muse-email.ts';

export async function pollEmailHandoffs(engine: ResearchEngine, opts: { resume?: boolean } = {}): Promise<Array<{ researchId: string; handoffId: string; imported: boolean; error?: string }>> {
  const out: Array<{ researchId: string; handoffId: string; imported: boolean; error?: string }> = [];
  const provider = engine.registry.get('muse-email');
  if (!(provider instanceof MuseEmailProvider) || !(await provider.readyTransport())) return out;
  for (const r of engine.store.all<{ id: string }>("SELECT id FROM research WHERE state = 'WAITING_FOR_HUMAN'")) {
    if (engine.isRunning(r.id)) continue;
    const w = engine.working(r.id);
    const pending = (w.waiting?.handoffs ?? []).filter((h) => h.provider === 'muse-email');
    if (!pending.length) continue;
    for (const h of pending) {
      try {
        const imported = await provider.poll(r.id, h.handoffId);
        out.push({ researchId: r.id, handoffId: h.handoffId, imported });
        if (imported) { const cur = engine.working(r.id); if (cur.waiting?.handoffs) cur.waiting.handoffs = cur.waiting.handoffs.filter((x) => x.handoffId !== h.handoffId); engine.store.saveWorking(r.id, cur); engine.event(r.id, 'muse.email_reply_imported', { handoffId: h.handoffId }); }
      } catch (e) { out.push({ researchId: r.id, handoffId: h.handoffId, imported: false, error: (e as Error).message }); }
    }
    const left = engine.working(r.id).waiting?.handoffs ?? [];
    if (opts.resume !== false && !left.length) void engine.resume(r.id).catch((e) => engine.event(r.id, 'run.error', { error: (e as Error).message }));
  }
  return out;
}

export function startEmailWatcher(engine: ResearchEngine, everyMs = 120_000): NodeJS.Timeout {
  const t = setInterval(() => void pollEmailHandoffs(engine).catch(() => undefined), everyMs);
  t.unref();
  return t;
}
