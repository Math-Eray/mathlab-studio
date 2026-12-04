import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { api, useResource } from '../api';
import { Button, fieldClass, cn } from '../ui';
import { L } from '../progress';
import { EFFORT, ROLE, effortOf, useModelChoices, withChoice, type Slot } from './RosterEditor';

const VENDOR: Record<string, string> = { 'codex-cli': 'GPT（Codex）', 'claude-cli': 'Claude', 'antigravity-cli': 'Gemini', 'gemini-handoff': 'Gemini' };

/** Providers named in a "slot (provider) KIND: …" blocking note. */
export function blockedProviders(detail: string): string[] {
  return [...new Set([...detail.matchAll(/\(([\w-]+)\) (?:USAGE_LIMIT|AUTH|POLICY|NOT_INSTALLED|CONFIG)\b/g)].map((m) => m[1]!))];
}

/**
 * Shown when a study is parked because a subscription cannot serve: the user picks another one, every role that used
 * the blocked subscription moves to it, and the study resumes. Only ever on the user's click; nothing is automatic.
 */
export function SwitchSubscription({ id, r, onDone }: { id: string; r: any; onDone: () => void }) {
  const blocked = blockedProviders(String(r.working?.waiting?.detail ?? ''));
  const slots = r.config.slots as Slot[];
  const affected = slots.filter((s) => blocked.includes(s.provider));
  const { data: providers } = useResource<any[]>('/providers', 60_000);
  const usable = new Set((providers ?? []).filter((p) => p.health?.ok && p.capabilities?.usage_limit_status?.state !== 'limited').map((p) => p.id));
  const choices = useModelChoices().filter((c) => !blocked.includes(c.provider) && usable.has(c.provider) && c.billing !== 'api' && !c.provider.startsWith('muse'));
  const [key, setKey] = useState(''); const [effort, setEffort] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string>();
  if (!affected.length) return null;
  const chosen = choices.find((c) => c.key === key) ?? choices.find((c) => c.key === 'claude-cli:claude-opus-5-5') ?? choices[0];
  const current = effort || effortOf(affected[0]!) || '';
  const picked = chosen && withChoice(affected[0]!, chosen, current);
  const groups = [...new Set(choices.map((c) => c.group))];
  const roles = [...new Set(affected.map((s) => { const n = ROLE[s.role]; return n ? L(n[0], n[1]) : s.role; }))];
  const shared = chosen && slots.some((s) => !blocked.includes(s.provider) && s.provider === chosen.provider && ['solver', 'reviewer', 'final-reviewer'].includes(s.role));
  const nearLimit = !!chosen && (providers ?? []).some((p) => p.id === chosen.provider && p.capabilities?.usage_limit_status?.state === 'warning');
  const from = blocked.map((b) => VENDOR[b] ?? b).join(L('、', ', '));
  const go = async () => {
    if (!chosen) return;
    setBusy(true); setErr(undefined);
    try {
      await api(`/research/${id}/slots`, { method: 'PUT', json: { slots: slots.map((s) => (blocked.includes(s.provider) ? withChoice(s, chosen, current) : s)) } });
      await api(`/research/${id}/resume`, { method: 'POST' });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); onDone(); }
  };
  return (
    <div className="mt-4 rounded-[12px] border border-line bg-panel p-4">
      <div className="text-[13.5px] font-semibold text-ink">{L('换一个订阅，现在就接着做', 'Switch subscription and continue now')}</div>
      <p className="mt-0.5 text-[12.5px] text-ink-2">{L(`这项研究里用 ${from} 的 ${affected.length} 个角色（${roles.join('、')}）会一起改用：`, `All ${affected.length} roles on ${from} in this study (${roles.join(', ')}) move to:`)}</p>
      {providers && !choices.length ? <p className="mt-2 text-[12.5px] text-bad">{L('现在没有其他可用的订阅。请到「设置」里检查登录状态。', 'No other subscription is available. Check sign-in under Settings.')}</p> : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select aria-label={L('换成的模型', 'Replacement model')} className={cn(fieldClass, 'h-[34px] w-[230px] py-0')} value={chosen?.key ?? ''} onChange={(e) => setKey(e.target.value)}>
            {!chosen && <option value="">{L('正在读取可用订阅…', 'Loading subscriptions…')}</option>}
            {groups.map((g) => <optgroup key={g} label={g}>{choices.filter((c) => c.group === g).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</optgroup>)}
          </select>
          {!!chosen?.efforts.length && picked && (
            <select aria-label={L('推理程度', 'Reasoning level')} className={cn(fieldClass, 'h-[34px] w-[120px] py-0')} value={effortOf(picked) ?? ''} onChange={(e) => setEffort(e.target.value)}>
              {chosen.efforts.map((x) => <option key={x} value={x}>{L(EFFORT[x]?.[0] ?? x, EFFORT[x]?.[1] ?? x)}</option>)}
            </select>
          )}
          <Button variant="primary" className="h-[34px]" disabled={!chosen || busy || r.running} onClick={() => void go()}><ArrowLeftRight size={14} /> {L('换过去并继续', 'Switch and continue')}</Button>
        </div>
      )}
      {nearLimit && <p className="mt-2 text-[12px] text-warn">{L('这个订阅已经接近用量上限，换过去可能很快又会停下。', 'This subscription is close to its usage limit, so the study may soon pause again.')}</p>}
      <p className="mt-2 text-[12px] text-ink-3">
        {shared ? L('换完后会有更多角色是同一家模型，互相审查的独立性会变弱。', 'More roles will then share one vendor, so cross-checking is less independent. ') : ''}
        {L('只改这一项研究，之后可以在右侧改回来。', 'Only this study changes; you can switch back on the right.')}
        {blocked.includes('codex-cli') ? L(' 如果你有另一个 ChatGPT 账号，也可以先在终端运行 codex login 换账号，再点「继续」。', ' With a second ChatGPT account you can instead run codex login in a terminal, then Resume.') : ''}
      </p>
      {err && <div className="mt-1 text-[12px] text-bad">{err}</div>}
    </div>
  );
}
