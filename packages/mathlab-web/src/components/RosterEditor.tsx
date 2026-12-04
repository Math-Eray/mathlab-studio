import { useMemo } from 'react';
import { useResource } from '../api';
import { L } from '../progress';

export interface Slot { slot: string; role: string; provider: string; model?: string; effort?: string; billing: 'subscription' | 'api' | 'manual' }
export interface Choice { key: string; provider: string; base?: string; label: string; group: string; efforts: string[]; effortInId: boolean; billing: Slot['billing'] }

export const ROLE: Record<string, [string, string, string, string]> = {
  planner: ['规划', 'Planning', '读题、拆解问题', 'Fixes the statement and plan'],
  solver: ['求证', 'Prover', '给出证明', 'Writes the proof'],
  reviewer: ['审稿', 'Referee', '严格挑错', 'Hunts for errors'],
  repairer: ['修复', 'Repair', '按审稿意见修证明', 'Fixes reviewed issues'],
  formalizer: ['Lean 形式化', 'Lean', '把证明写成 Lean 4', 'Writes the Lean proof'],
  writer: ['写论文', 'Writer', '撰写 LaTeX 论文', 'Writes the paper'],
  'final-reviewer': ['终审', 'Final review', '独立终审', 'Independent final review'],
  literature: ['文献', 'Literature', '文献检索', 'Literature search'],
  novelty: ['原创性', 'Novelty', '原创性审核', 'Novelty audit'],
};
export const EFFORT: Record<string, [string, string]> = { minimal: ['最低', 'minimal'], low: ['低', 'low'], medium: ['中', 'medium'], high: ['高', 'high'], xhigh: ['很高', 'xhigh'], max: ['最高', 'max'], ultra: ['极限（会自动分派子任务）', 'ultra (auto-delegates)'] };
const pretty = (id: string) => id.replace(/^gemini-4-/, 'Gemini 4 ').replace(/^claude-(opus|sonnet|haiku|fable)-(\d)-(\d)$/, (_m, a: string, b, c) => `Claude ${a[0]!.toUpperCase()}${a.slice(1)} ${b}.${c}`).replace(/\b([a-z])/g, (m) => m.toUpperCase());

export function useModelChoices(): Choice[] {
  const { data } = useResource<any[]>('/providers', 0);
  return useMemo(() => {
    const out: Choice[] = [];
    for (const p of data ?? []) {
      const caps = p.capabilities; if (!caps) continue;
      const billing: Slot['billing'] = caps.billing === 'api' ? 'api' : caps.billing === 'manual' ? 'manual' : 'subscription';
      if (p.id === 'antigravity-cli') {
        const bases = new Map<string, string[]>();
        for (const m of caps.available_models ?? []) { const mm = /^(gemini-4-[a-z]+)-(low|medium|high|xhigh)$/.exec(m.id); if (mm) bases.set(mm[1]!, [...(bases.get(mm[1]!) ?? []), mm[2]!]); }
        const order = ['low', 'medium', 'high', 'xhigh'];
        for (const [base, efforts] of bases) out.push({ key: `${p.id}:${base}`, provider: p.id, base, label: pretty(base), group: 'Gemini（agy 订阅）', efforts: order.filter((e) => efforts.includes(e)), effortInId: true, billing });
      } else if (p.id === 'codex-cli') {
        for (const m of caps.available_models ?? []) out.push({ key: `${p.id}:${m.id}`, provider: p.id, base: m.id, label: m.displayName ?? m.id, group: 'GPT（Codex 订阅）', efforts: m.efforts ?? [], effortInId: false, billing });
      } else if (p.id === 'claude-cli') {
        const ids = new Set<string>(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
        for (const m of caps.available_models ?? []) if (/^claude-(opus|sonnet|haiku|fable)-\d-\d$/.test(m.id)) ids.add(m.id);
        for (const id of ids) out.push({ key: `${p.id}:${id}`, provider: p.id, base: id, label: pretty(id), group: 'Claude（Claude Code 订阅）', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], effortInId: false, billing });
      } else if (billing === 'manual') {
        out.push({ key: p.id, provider: p.id, label: p.id === 'muse-email' ? L('Muse（邮件自动收发）', 'Muse (email)') : p.id === 'muse-handoff' ? L('Muse（手动交接）', 'Muse (manual)') : p.id === 'gemini-handoff' ? L('Gemini（手动交接）', 'Gemini (manual)') : p.id, group: L('Muse 与手动交接', 'Muse and manual'), efforts: [], effortInId: false, billing });
      } else if (p.health?.ok) {
        for (const m of caps.available_models ?? []) out.push({ key: `${p.id}:${m.id}`, provider: p.id, base: m.id, label: m.id, group: `${p.id}（API 按量计费）`, efforts: m.efforts ?? [], effortInId: false, billing });
      }
    }
    return out;
  }, [data]);
}

/** The slot re-assigned to a model choice; keeps the effort when the new model offers it. */
export function withChoice(s: Slot, c: Choice, effort?: string): Slot {
  const e = effort && c.efforts.includes(effort) ? effort : c.efforts.includes('high') ? 'high' : c.efforts.at(-1);
  return { ...s, provider: c.provider, billing: c.billing, model: c.effortInId ? `${c.base}-${e}` : c.base, effort: c.effortInId ? undefined : c.efforts.length ? e : undefined };
}

function choiceOf(s: Slot, choices: Choice[]): Choice | undefined {
  if (s.provider === 'antigravity-cli') { const base = s.model?.replace(/-(low|medium|high|xhigh)$/, ''); return choices.find((c) => c.provider === s.provider && c.base === base); }
  return choices.find((c) => c.provider === s.provider && (c.base === s.model || (!c.base && !s.model)));
}
export function effortOf(s: Slot): string | undefined { return s.provider === 'antigravity-cli' ? /-(low|medium|high|xhigh)$/.exec(s.model ?? '')?.[1] : s.effort; }

export interface RosterPolicy { solverStrategy?: 'parallel' | 'escalate'; finalReviewers?: string[] }

/** What a slot does under the current solver / final-review policy (shown under the role name). */
function policyNote(s: Slot, slots: Slot[], p?: RosterPolicy): [string, string] | null {
  if (!p) return null;
  if (s.role === 'solver' && slots.filter((x) => x.role === 'solver').length > 1) {
    const i = slots.filter((x) => x.role === 'solver').findIndex((x) => x.slot === s.slot);
    if (p.solverStrategy === 'escalate') return i === 0 ? ['先由这一位求证', 'Proves first'] : [`第 ${i + 1} 位：前一位卡壳时才启用`, `#${i + 1}: used only when the previous one is stuck`];
    return ['与其他求证者同时独立求证（互不可见）', 'Works in parallel, independently'];
  }
  if (s.role === 'final-reviewer' && p.finalReviewers) return p.finalReviewers.includes(s.slot) ? ['必须通过', 'Must pass'] : ['当前终审设置未使用', 'Not used by the final-review setting'];
  return null;
}

export function RosterEditor({ slots, onChange, policy, compact }: { slots: Slot[]; onChange: (s: Slot[]) => void; policy?: RosterPolicy; compact?: boolean }) {
  const choices = useModelChoices();
  const groups = [...new Set(choices.map((c) => c.group))];
  const field = 'h-[32px] w-full rounded-[8px] border border-line bg-panel px-2 text-[12.5px] text-ink outline-none focus:border-accent';
  const set = (i: number, c: Choice, effort?: string) => onChange(slots.map((x, j) => (j === i ? withChoice(x, c, effort) : x)));
  if (!choices.length) return <p className="p-4 text-[12.5px] text-ink-3">{L('正在读取可用模型…', 'Loading models…')}</p>;
  return (
    <div className="divide-y divide-line">
      {slots.map((s, i) => {
        const c = choiceOf(s, choices); const e = effortOf(s); const role = ROLE[s.role] ?? [s.role, s.role, '', ''];
        return (
          <div key={s.slot} className={compact ? 'grid grid-cols-1 items-center gap-2 px-4 py-3' : 'grid grid-cols-[minmax(0,1fr)_128px] items-center gap-x-2 gap-y-1.5 px-4 py-2.5'}>
            <div className={compact ? undefined : 'col-span-2'}><div className="text-[13px] font-semibold text-ink">{L(role[0], role[1])}{s.slot.includes(':') && <span className="ml-1 text-[11.5px] font-normal text-ink-3">{s.slot.split(':')[1]}</span>}</div><div className="text-[11.5px] text-ink-3">{(() => { const n = policyNote(s, slots, policy); return n ? L(n[0], n[1]) : L(role[2], role[3]); })()}</div></div>
            <select aria-label={L('模型', 'Model')} className={field} value={c?.key ?? ''} onChange={(ev) => { const nc = choices.find((x) => x.key === ev.target.value); if (nc) set(i, nc, e); }}>
              {!c && <option value="">{s.provider}{s.model ? ` / ${s.model}` : ''}</option>}
              {groups.map((g) => <optgroup key={g} label={g}>{choices.filter((x) => x.group === g).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>)}
            </select>
            <select aria-label={L('推理程度', 'Reasoning level')} className={field} disabled={!c?.efforts.length} value={e ?? ''} onChange={(ev) => c && set(i, c, ev.target.value)}>
              {!c?.efforts.length && <option value="">{L('不适用', 'n/a')}</option>}
              {c?.efforts.map((x) => <option key={x} value={x}>{L(EFFORT[x]?.[0] ?? x, EFFORT[x]?.[1] ?? x)}</option>)}
            </select>
          </div>
        );
      })}
    </div>
  );
}
