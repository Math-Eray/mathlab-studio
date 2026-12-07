/** Polls the inbox for Muse replies to pending email handoffs and resumes research when all are answered. */
import type { ResearchEngine } from '../engine/orchestrator.ts';
import { MuseEmailProvider } from '../providers/muse-email.ts';

export async function pollEmailHandoffs(engine: ResearchEngine, opts: { resume?: boolean; researchId?: string } = {}): Promise<Array<{ researchId: string; handoffId: string; imported: boolean; error?: string }>> {
  const out: Array<{ researchId: string; handoffId: string; imported: boolean; error?: string }> = [];
  const provider = engine.registry.get('muse-email');
  if (!(provider instanceof MuseEmailProvider) || !(await provider.readyTransport())) return out;
  for (const r of engine.store.all<{ id: string }>("SELECT id FROM research WHERE state = 'WAITING_FOR_HUMAN'")) {
    if (opts.researchId && r.id !== opts.researchId || engine.isRunning(r.id)) continue;
    const w = engine.working(r.id);
    const pending = (w.waiting?.handoffs ?? []).filter((h) => h.provider === 'muse-email');
    if (!pending.length) continue;
    let ready = 0;
    for (const h of pending) {
      try {
        const imported = await provider.poll(r.id, h.handoffId);
        out.push({ researchId: r.id, handoffId: h.handoffId, imported });
        if (imported) ready += 1;
      } catch (e) { out.push({ researchId: r.id, handoffId: h.handoffId, imported: false, error: (e as Error).message }); }
    }
    if (opts.resume !== false && ready === pending.length && w.waiting?.handoffs?.length === ready
      && !engine.isRunning(r.id) && engine.research(r.id).state === 'WAITING_FOR_HUMAN') {
      engine.event(r.id, 'muse.email_reply_imported', { handoffs: pending.map((h) => h.handoffId) });
      void engine.resume(r.id).catch((e) => engine.event(r.id, 'run.error', { error: (e as Error).message }));
    }
  }
  return out;
}

export function startEmailWatcher(engine: ResearchEngine, everyMs = 120_000): NodeJS.Timeout {
  let checking = false;
  const check = () => {
    if (checking) return;
    checking = true;
    void pollEmailHandoffs(engine).catch(() => undefined).finally(() => { checking = false; });
  };
  const t = setInterval(check, everyMs);
  check();
  t.unref();
  return t;
}
