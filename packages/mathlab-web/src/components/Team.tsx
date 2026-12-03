import { useResource } from '../api';
import { cn, Dot } from '../ui';
import { L } from '../progress';

/** The research team in plain words: who does what, and whether they can work right now. */
const MEMBERS = [
  { id: 'antigravity-cli', name: 'Gemini 4 Neon', zh: '主力求证、修复证明', en: 'Main prover and repair' },
  { id: 'codex-cli', name: 'GPT-6.2 Sol', zh: '独立求证、Lean 形式化、终审', en: 'Second prover, Lean, final review' },
  { id: 'claude-cli', name: 'Claude Opus 5.5', zh: '规划、严格审稿、写论文、终审', en: 'Planning, refereeing, writing' },
  { id: 'muse-email', name: 'Muse', zh: '文献检索、原创性审核（邮件）', en: 'Literature and novelty (email)' },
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
        const status = !p ? L('检查中…', 'checking…') : limited ? L('额度用完，等待恢复', 'usage limit reached') : p.health?.ok ? L('可以工作', 'ready') : L('未连接', 'not connected');
        return (
          <li key={m.id} className="flex items-start gap-2.5">
            <span className="mt-[7px]"><Dot tone={tone as never} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-semibold text-ink">{m.name}</span>
                <span className={cn('shrink-0 text-[11.5px]', tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : tone === 'bad' ? 'text-bad' : 'text-ink-3')}>{status}</span>
              </div>
              {!compact && <div className="text-[12px] text-ink-3">{L(m.zh, m.en)}</div>}
            </div>
          </li>
        );
      })}
      <li className="flex items-start gap-2.5">
        <span className="mt-[7px]"><Dot tone="ok" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2"><span className="text-[13px] font-semibold text-ink">Lean 4 + SymPy</span><span className="text-[11.5px] text-ok">{L('本机', 'local')}</span></div>
          {!compact && <div className="text-[12px] text-ink-3">{L('机器检查证明、沙箱计算', 'Kernel checks and sandboxed maths')}</div>}
        </div>
      </li>
    </ul>
  );
}
