import { useResource } from '../api';
import { cn, Dot } from '../ui';

/** The research team in plain words: who does what, and whether they can work right now. */
const MEMBERS = [
  { id: 'antigravity-cli', name: 'Gemini 4 Neon', en: 'Main prover and repair' },
  { id: 'codex-cli', name: 'GPT-6.2 Sol', en: 'Second prover, Lean, final review' },
  { id: 'claude-cli', name: 'Claude Opus 5.5', en: 'Planning, refereeing, writing' },
  { id: 'muse-email', name: 'Muse', en: 'Literature and novelty (email)' },
];

export function Team({ compact }: { compact?: boolean }) {
  const { data } = useResource<any[]>('/providers', 60_000);
  const byId = new Map((data ?? []).map((p) => [p.id, p]));
  return (
    <ul className={cn('flex flex-col', compact ? 'gap-2.5' : 'gap-3')}>
      {MEMBERS.map((m) => {
        const p = byId.get(m.id);
        const detail = String(p?.health?.detail ?? '');
        const limited = /usage limit|limited/i.test(detail) || p?.capabilities?.usage_limit_status?.state === 'limited';
        const tone = !p ? 'idle' : limited ? 'warn' : p.health?.ok ? 'ok' : 'bad';
        const status = !p ? 'checking…' : limited ? 'usage limit reached' : p.health?.ok ? 'ready' : 'not connected';
        return (
          <li key={m.id} className="flex items-start gap-2.5">
            <span className="mt-[7px]"><Dot tone={tone as never} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-semibold text-ink">{m.name}</span>
                <span className={cn('shrink-0 text-[11.5px]', tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : tone === 'bad' ? 'text-bad' : 'text-ink-3')}>{status}</span>
              </div>
              {!compact && <div className="text-[12px] text-ink-3">{m.en}</div>}
            </div>
          </li>
        );
      })}
      <li className="flex items-start gap-2.5">
        <span className="mt-[7px]"><Dot tone="ok" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2"><span className="text-[13px] font-semibold text-ink">Lean 4 + SymPy</span><span className="text-[11.5px] text-ok">{'local'}</span></div>
          {!compact && <div className="text-[12px] text-ink-3">{'Kernel checks and sandboxed maths'}</div>}
        </div>
      </li>
    </ul>
  );
}
