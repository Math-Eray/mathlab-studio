/**
 * Study side panels: who does the selected step (pick the model and reasoning level), what is happening right now
 * (internal step, model, elapsed time, live output, recent sub-steps), what knowledge and strategy the study uses, and
 * the conversation with the research.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { api, fmtTime, useResource, type AgentEvent, type LiveEvent } from '../api';
import { Badge, Button, Tex, cn, fieldClass } from '../ui';
import { L, STAGES } from '../progress';
import { stateLabel } from '../i18n';
import { RosterEditor, useModelChoices, type Slot } from './RosterEditor';

/** Which roster roles work in each of the eight stages. */
export const STAGE_ROLES: Record<string, string[]> = {
  understand: ['planner'], literature: ['literature'], prove: ['solver', 'formalizer'], review: ['reviewer', 'repairer'],
  lean: ['formalizer'], paper: ['writer', 'final-reviewer'], novelty: ['novelty'], approve: [],
};
export const modelLabel = (s: Slot) => `${(s.model ?? s.provider).replace(/^claude-(opus|sonnet|haiku|fable)-(\d)-(\d)$/, (_m, a: string, b, c) => `Claude ${a[0]!.toUpperCase()}${a.slice(1)} ${b}.${c}`).replace(/^gemini-4-([a-z]+)-([a-z]+)$/, (_m, a: string, e) => `Gemini 4 ${a[0]!.toUpperCase()}${a.slice(1)} · ${e}`)}${s.effort ? ` · ${s.effort}` : ''}`;

export function StepModels({ id, r, stageKey, reload }: { id: string; r: any; stageKey: string; reload: () => void }) {
  const stage = STAGES.find((s) => s.key === stageKey)!;
  const roles = STAGE_ROLES[stageKey] ?? [];
  const all = r.config.slots as Slot[];
  const [draft, setDraft] = useState<Slot[]>(all);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  useEffect(() => { setDraft(r.config.slots); setMsg(undefined); }, [stageKey, r.config.slots]);
  const mine = draft.filter((s) => roles.includes(s.role));
  const dirty = JSON.stringify(mine) !== JSON.stringify(all.filter((s) => roles.includes(s.role)));
  const save = async () => {
    try { await api(`/research/${id}/slots`, { method: 'PUT', json: { slots: draft } }); setMsg({ ok: true, text: r.running ? L('已保存，从这一步的下一次模型调用开始生效。', 'Saved; applies from the next model call of this step.') : L('已保存。', 'Saved.') }); reload(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  };
  return (
    <section className="rounded-[14px] border border-line bg-panel">
      <header className="border-b border-line px-4 py-3">
        <div className="text-[12px] text-ink-3">{L('这一步由谁来做', 'Who does this step')}</div>
        <div className="text-[15px] font-semibold text-ink">{L(stage.zh, stage.en)}</div>
      </header>
      {roles.length === 0 ? <p className="px-4 py-4 text-[13px] text-ink-2">{L('这一步由你来确认，不调用模型。', 'This step is your approval; no model is called.')}</p> : (
        <>
          <RosterEditor slots={mine} onChange={(next) => setDraft(draft.map((s) => next.find((n) => n.slot === s.slot) ?? s))} policy={{ solverStrategy: r.config.solverStrategy, finalReviewers: r.config.finalReviewers }} compact />
          <div className="flex items-center gap-2 border-t border-line px-4 py-3">
            <Button size="sm" variant="primary" disabled={!dirty} onClick={() => void save()}>{L('保存', 'Save')}</Button>
            {dirty && <Button size="sm" variant="ghost" onClick={() => setDraft(all)}>{L('还原', 'Reset')}</Button>}
            {msg && <span className={cn('text-[12px]', msg.ok ? 'text-ok' : 'text-bad')}>{msg.text}</span>}
          </div>
        </>
      )}
    </section>
  );
}

const SUBSTEP = new Set(['node.started', 'node.finished', 'node.failed', 'state.transition', 'candidate.saved', 'review.saved', 'lean.result', 'selection.picked', 'counterexample.found', 'guidance.added', 'config.slots_changed', 'recovery.imported', 'discovery.started', 'run.stopped', 'run.error', 'chat.answered']);
const subTitle = (e: LiveEvent): string => {
  const p = e.payload ?? {};
  switch (e.type) {
    case 'node.started': return L(`开始：${stateLabel(p.node)}（${p.slot} · ${p.model ?? p.provider}${p.effort ? ` · ${p.effort}` : ''}）`, `Started ${p.node} (${p.slot} · ${p.model ?? p.provider})`);
    case 'node.finished': return L(`完成：${stateLabel(p.node ?? e.node)}`, `Finished ${p.node ?? e.node}`);
    case 'node.failed': return p.kind === 'CANCELLED' ? L(`暂停时中断了「${stateLabel(p.node)}」，继续后会重新开始这一步`, `${p.node} interrupted by pause; it restarts on resume`) : L(`失败：${stateLabel(p.node)}（${p.kind}）`, `Failed ${p.node} (${p.kind})`);
    case 'recovery.imported': return L(`从仓库导入：${p.verified ?? 0} 条已验证、${p.unverified ?? 0} 条待验证、${p.open ?? 0} 个开放问题`, `Imported from the repository: ${p.verified ?? 0} verified, ${p.unverified ?? 0} unverified, ${p.open ?? 0} open`);
    case 'discovery.started': return L('从 Muse 候选开始研究', 'Started from a Muse candidate');
    case 'chat.answered': return L('回答了你的提问', 'Answered your question');
    case 'state.transition': return L(`${stateLabel(p.from)} → ${stateLabel(p.to)}${p.note ? `：${p.note}` : ''}`, `${p.from} → ${p.to}${p.note ? `: ${p.note}` : ''}`);
    case 'candidate.saved': return L(`收到证明候选（${p.slot}，${p.verdict}）`, `Candidate from ${p.slot} (${p.verdict})`);
    case 'review.saved': return L(`审稿意见：${p.verdict ?? ''}`, `Review: ${p.verdict ?? ''}`);
    case 'lean.result': return p.ok ? L('Lean 检查通过', 'Lean check passed') : L('Lean 检查没通过', 'Lean check failed');
    case 'guidance.added': return L(`加入研究指导：${String(p.text).slice(0, 60)}`, `Guidance added: ${String(p.text).slice(0, 60)}`);
    case 'config.slots_changed': return L('更换了模型', 'Models changed');
    case 'run.stopped': return L(`停下：${stateLabel(p.state)}`, `Stopped: ${p.state}`);
    case 'run.error': return L(`出错：${String(p.error).slice(0, 80)}`, `Error: ${String(p.error).slice(0, 80)}`);
    default: return e.type;
  }
};

/** What is happening right now: internal step, model, elapsed time, live output, recent sub-steps. */
export function NowActivity({ r, events, agent }: { r: any; events: LiveEvent[]; agent: Record<string, AgentEvent[]> }) {
  const lastStart = [...events].reverse().find((e) => e.type === 'node.started');
  const finished = lastStart && events.some((e) => e.seq > lastStart.seq && (e.type === 'node.finished' || e.type === 'node.failed') && (e.payload?.node ?? e.node) === lastStart.payload?.node);
  const active = r.running && lastStart && !finished ? lastStart : null;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!active) return; const h = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(h); }, [active]);
  const live = useMemo(() => {
    if (!active) return '';
    const evs = (agent[active.payload.slot] ?? []).filter((x) => x.node === active.payload.node);
    return evs.map((x) => x.event.text ?? x.event.message ?? '').join('').slice(-1800);
  }, [active, agent]);
  const outRef = useRef<HTMLDivElement>(null);
  useEffect(() => { outRef.current?.scrollTo({ top: outRef.current.scrollHeight }); }, [live]);
  const recent = events.filter((e) => SUBSTEP.has(e.type)).slice(-8).reverse();
  const secs = active ? Math.max(0, Math.round((now - Date.parse(active.ts)) / 1000)) : 0;
  return (
    <section className="rounded-[14px] border border-line bg-panel p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[14px] font-semibold text-ink">{L('具体做到哪一步', 'Exactly where it is')}</h3>
        <span className="mono text-[11.5px] text-ink-3">{stateLabel(r.state)} · {L(`第 ${r.round ?? 0} 轮`, `round ${r.round ?? 0}`)}</span>
      </div>
      {active ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink">
            <span className="breathe inline-block size-[8px] rounded-full bg-run" />
            <span className="font-medium">{stateLabel(active.payload.node)}</span>
            <span className="text-ink-3">·</span><span className="mono text-[12px] text-ink-2">{active.payload.slot} · {active.payload.model ?? active.payload.provider}{active.payload.effort ? ` · ${active.payload.effort}` : ''}</span>
            <span className="mono ml-auto text-[12px] text-ink-3">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
          </div>
          <div className="mt-1 text-[12px] text-ink-3">{L(`第 ${active.payload.attempt ?? 1} 次尝试 · 上下文约 ${active.payload.contextTokens ?? '?'} tokens`, `attempt ${active.payload.attempt ?? 1} · context ≈ ${active.payload.contextTokens ?? '?'} tokens`)}</div>
          <div ref={outRef} className="mono mt-3 max-h-[220px] overflow-y-auto whitespace-pre-wrap rounded-[10px] border border-line bg-panel-2 p-3 text-[11.5px] leading-relaxed text-ink-2">{live || L('模型在思考，还没有输出文字（有的模型只在最后一次性给出答案）。', 'The model is working; no text yet (some models only answer at the end).')}</div>
        </div>
      ) : <p className="mt-3 text-[13px] text-ink-2">{r.running ? L('正在两步之间切换…', 'Moving between steps…') : L('现在没有模型在运行。', 'No model is running right now.')}</p>}
      {recent.length > 0 && (
        <ol className="mt-4 flex flex-col border-t border-line pt-2">
          {recent.map((e) => <li key={e.seq} className="flex gap-4 py-1.5 text-[12.5px]"><span className="mono w-[64px] shrink-0 text-[11px] text-ink-3">{fmtTime(e.ts)}</span><span className={cn('min-w-0 flex-1 text-ink-2', ((e.type === 'node.failed' && e.payload?.kind !== 'CANCELLED') || e.type === 'run.error') && 'text-bad')}>{subTitle(e)}</span></li>)}
        </ol>
      )}
    </section>
  );
}

/** What knowledge and strategy this study actually uses. */
export function StudySources({ id }: { id: string }) {
  const { data } = useResource<any>(`/research/${id}/sources`, 15000);
  if (!data) return null;
  const tone = (v: string) => (['FORMALLY_VERIFIED', 'EXACT_COMPUTATION', 'SOURCE_BACKED'].includes(v) ? 'ok' : 'plain') as 'ok' | 'plain';
  return (
    <section className="rounded-[14px] border border-line bg-panel p-5 text-[12.5px]">
      <h3 className="text-[14px] font-semibold text-ink">{L('这项研究用到的经验与策略', 'Experience and strategy in use')}</h3>
      <dl className="mt-3 grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-ink-2">
        <dt className="text-ink-3">{L('策略版本', 'Strategy')}</dt><dd className="mono text-[11.5px]">{data.strategy.production}{Object.keys(data.strategy.params).length ? ` ${JSON.stringify(data.strategy.params)}` : L('（默认）', ' (defaults)')}</dd>
        <dt className="text-ink-3">{L('求证方式', 'Provers')}</dt><dd>{data.policy.solverStrategy === 'escalate' ? L('一次一位，卡住再换下一位', 'One at a time, escalate when stuck') : L('多位同时独立求证', 'In parallel')}</dd>
        <dt className="text-ink-3">{L('终审', 'Final review')}</dt><dd>{data.policy.finalReviewers ? data.policy.finalReviewers.join(', ') : L('三位都要通过（原规则）', 'All three must pass')}</dd>
        <dt className="text-ink-3">{L('技能', 'Skills')}</dt><dd>{data.skills.map((s: any) => s.name).join('、') || '—'}</dd>
        <dt className="text-ink-3">{L('其他上下文', 'Other context')}</dt><dd>{[data.recovery && L('仓库恢复报告', 'recovery report'), data.priorWork && L('前人进展', 'prior work'), data.guidance && L(`${data.guidance} 条你的指导`, `${data.guidance} guidance note(s)`)].filter(Boolean).join('、') || '—'}</dd>
      </dl>
      <div className="mt-3 border-t border-line pt-3">
        <div className="text-ink-3">{L(`经验库里被用到的条目（${data.experience.length}）`, `Experience entries used (${data.experience.length})`)}</div>
        {data.experience.length === 0 && <p className="mt-1 text-ink-3">{L('还没有用到——只有和这道题真正相关的条目才会放进上下文。', 'None yet — only entries that genuinely match this problem are added.')}</p>}
        <ul className="mt-1.5 flex flex-col gap-1.5">{data.experience.slice(0, 8).map((e: any) => <li key={e.id} className="flex items-start gap-2"><Badge tone={tone(e.verification)} className="shrink-0">{e.verification === 'FORMALLY_VERIFIED' ? 'Lean' : e.verification === 'UNVERIFIED' ? L('线索', 'lead') : e.verification}</Badge><span className="min-w-0 flex-1 text-ink-2"><Tex>{e.title}</Tex></span></li>)}</ul>
      </div>
    </section>
  );
}

/** Conversation with the research (docked on the right of the study). */
export function StudyChatPanel({ id, r, onClose }: { id: string; r: any; onClose: () => void }) {
  const { data, reload } = useResource<{ messages: any[]; guidance: Array<{ id: string; text: string; at: string }> }>(`/research/${id}/chat`, 0);
  const choices = useModelChoices().filter((c) => c.billing !== 'manual');
  const planner = (r.config.slots as Slot[]).find((s) => s.role === 'planner');
  const [key, setKey] = useState<string>(); const [effort, setEffort] = useState<string>();
  const choice = choices.find((c) => c.key === key) ?? choices.find((c) => c.provider === planner?.provider && (c.base === planner?.model || (c.effortInId && planner?.model?.startsWith(c.base ?? '')))) ?? choices[0];
  const [text, setText] = useState(''); const [asGuidance, setAsGuidance] = useState(false); const [err, setErr] = useState<string>();
  const pending = (data?.messages ?? []).some((m) => m.status === 'pending');
  useEffect(() => { if (!pending) return; const h = setInterval(reload, 2000); return () => clearInterval(h); }, [pending, reload]);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [data?.messages.length, pending]);
  const send = async () => {
    if (!choice || !text.trim()) return; setErr(undefined);
    const e = effort && choice.efforts.includes(effort) ? effort : choice.efforts.includes('high') ? 'high' : choice.efforts.at(-1);
    try { await api(`/research/${id}/chat`, { json: { message: text.trim(), provider: choice.provider, model: choice.effortInId ? `${choice.base}-${e}` : choice.base, effort: choice.effortInId ? undefined : e, asGuidance } }); setText(''); setAsGuidance(false); reload(); }
    catch (x) { setErr((x as Error).message); }
  };
  return (
    <aside className="flex h-full w-[400px] shrink-0 flex-col border-l border-line bg-panel max-[1100px]:fixed max-[1100px]:inset-y-0 max-[1100px]:right-0 max-[1100px]:z-40 max-[1100px]:w-[min(420px,100vw)] max-[1100px]:shadow-[var(--shadow)]">
      <header className="flex min-h-[56px] items-center gap-2 border-b border-line px-4">
        <MessageSquare size={15} className="text-ink-3" /><h2 className="flex-1 text-[14px] font-semibold text-ink">{L('和研究对话', 'Talk to the research')}</h2>
        <button aria-label={L('关闭', 'Close')} onClick={onClose} className="rounded-[8px] p-1.5 text-ink-3 hover:bg-panel-2 hover:text-ink"><X size={15} /></button>
      </header>
      {(data?.guidance ?? []).length > 0 && (
        <div className="border-b border-line px-4 py-3">
          <div className="text-[12px] text-ink-3">{L('正在生效的研究指导（之后每一步都会看到）', 'Active guidance (seen by every later step)')}</div>
          <ul className="mt-1.5 flex flex-col gap-1">{data!.guidance.map((g) => <li key={g.id} className="flex items-start gap-2 text-[12.5px] text-ink"><span className="min-w-0 flex-1"><Tex>{g.text}</Tex></span><button className="text-[11.5px] text-ink-3 hover:text-bad" onClick={() => void api(`/research/${id}/guidance/${g.id}`, { method: 'DELETE' }).then(reload)}>{L('移除', 'Remove')}</button></li>)}</ul>
        </div>
      )}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {!(data?.messages ?? []).length && <p className="text-[13px] leading-relaxed text-ink-3">{L('可以问它这一步卡在哪、某个引理为什么不成立、下一步该试什么；也可以给方向，勾上“作为研究指导”，之后每一步的模型都会看到。对话不会改动冻结的命题，也不会自己推进研究。', 'Ask where it is stuck, why a lemma fails, what to try next — or give direction and tick “as guidance” so every later step sees it. Chat never changes the frozen statement or moves the study by itself.')}</p>}
        {(data?.messages ?? []).map((m) => (
          <div key={m.id} className={cn('mb-3 flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-[92%] rounded-[12px] px-3.5 py-2.5 text-[13.5px] leading-relaxed', m.role === 'user' ? 'bg-ink text-bg' : 'border border-line bg-panel-2 text-ink')}>
              {m.status === 'pending' ? <span className="breathe text-ink-3">{L('思考中…', 'Thinking…')}</span> : m.status === 'failed' ? <span className="text-bad">{m.error}</span> : <Tex>{String(m.text)}</Tex>}
              {m.role === 'user' && m.guidance ? <div className="mt-1 text-[11px] opacity-70">{L('已作为研究指导', 'Added as guidance')}</div> : null}
              {m.role === 'assistant' && m.status === 'done' && <div className="mt-1.5 flex items-center gap-3 text-[11px] text-ink-3"><span className="mono">{m.model ?? m.provider}</span><button className="hover:text-ink" onClick={() => void api(`/research/${id}/guidance`, { json: { text: String(m.text).slice(0, 4000) } }).then(reload)}>{L('采纳为研究指导', 'Use as guidance')}</button></div>}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-line p-3">
        <div className="mb-2 grid grid-cols-[minmax(0,1fr)_112px] gap-2">
          <select aria-label={L('对话模型', 'Model')} className={cn(fieldClass, 'h-[32px] py-1 text-[12.5px]')} value={choice?.key ?? ''} onChange={(e) => setKey(e.target.value)}>
            {[...new Set(choices.map((c) => c.group))].map((g) => <optgroup key={g} label={g}>{choices.filter((c) => c.group === g).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</optgroup>)}
          </select>
          <select aria-label={L('推理程度', 'Effort')} className={cn(fieldClass, 'h-[32px] py-1 text-[12.5px]')} disabled={!choice?.efforts.length} value={effort ?? (choice?.efforts.includes('high') ? 'high' : choice?.efforts.at(-1) ?? '')} onChange={(e) => setEffort(e.target.value)}>
            {!choice?.efforts.length && <option value="">—</option>}{choice?.efforts.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </div>
        <textarea className={cn(fieldClass, 'min-h-[76px] resize-y text-[13.5px]')} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send(); }} placeholder={L('问点什么，或者给研究一个方向…（⌘↩ 发送）', 'Ask something, or give direction… (⌘↩ to send)')} />
        <div className="mt-2 flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[12.5px] text-ink-2"><input type="checkbox" className="accent-[var(--ink)]" checked={asGuidance} onChange={(e) => setAsGuidance(e.target.checked)} />{L('作为研究指导', 'As guidance')}</label>
          <Button size="sm" variant="primary" className="ml-auto" disabled={!text.trim() || !choice} onClick={() => void send()}><Send size={13} />{L('发送', 'Send')}</Button>
        </div>
        {err && <p className="mt-1 text-[12px] text-bad">{err}</p>}
      </div>
    </aside>
  );
}
