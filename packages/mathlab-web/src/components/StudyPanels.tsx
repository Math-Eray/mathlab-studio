/**
 * Study side panels: who does the selected step (pick the model and reasoning level), what is happening right now
 * (internal step, model, elapsed time, live output, recent sub-steps), what knowledge and strategy the study uses, and
 * the conversation with the research.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, GitCommitHorizontal, MessageSquare, Play, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import { api, fmtTime, useResource, type AgentEvent, type LiveEvent } from '../api';
import { Badge, Button, SelectMenu, Tex, cn, fieldClass } from '../ui';
import { L, STAGES } from '../progress';
import { stateLabel } from '../i18n';
import { RosterEditor, useModelChoices, type Slot } from './RosterEditor';
import { go } from '../App';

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

const SUBSTEP = new Set(['node.started', 'node.finished', 'node.failed', 'state.transition', 'candidate.saved', 'review.saved', 'lean.result', 'selection.picked', 'counterexample.found', 'guidance.added', 'config.slots_changed', 'recovery.imported', 'discovery.started', 'run.continued', 'run.stopped', 'run.error', 'chat.answered', 'repair.attempt', 'lemma.attempt']);
const subTitle = (e: LiveEvent): string => {
  const p = e.payload ?? {};
  switch (e.type) {
    case 'node.started': return L(`开始：${stateLabel(p.node)}（${p.slot} · ${p.model ?? p.provider}${p.effort ? ` · ${p.effort}` : ''}）`, `Started ${p.node} (${p.slot} · ${p.model ?? p.provider})`);
    case 'repair.attempt': return p.outcome === 'blocked'
      ? L(`受阻 · ${p.target} · ${p.reason}`, `Blocked · ${p.target} · ${p.reason}`)
      : L(`待核验 · ${p.target}`, `Submitted for checking · ${p.target}`);
    case 'lemma.attempt': {
      const outcome = p.outcome === 'refuted' ? L('找到反例', 'Counterexample found')
        : p.outcome === 'no-counterexample' ? L('本次未找到反例', 'No counterexample in this attempt')
        : L('受阻', 'Blocked');
      return `${outcome} · ${p.target} · ${p.strategy}${p.detail ? ` · ${p.detail}` : ''}`;
    }
    case 'node.finished': return L(`完成：${stateLabel(p.node ?? e.node)}`, `Finished ${p.node ?? e.node}`);
    case 'node.failed': return p.kind === 'CANCELLED' ? L(`暂停时中断了「${stateLabel(p.node)}」，继续后会重新开始这一步`, `${p.node} interrupted by pause; it restarts on resume`) : L(`失败：${stateLabel(p.node)}（${p.kind}）`, `Failed ${p.node} (${p.kind})`);
    case 'recovery.imported': return L(`从仓库导入：${p.verified ?? 0} 条已验证、${p.unverified ?? 0} 条待验证、${p.open ?? 0} 个开放问题`, `Imported from the repository: ${p.verified ?? 0} verified, ${p.unverified ?? 0} unverified, ${p.open ?? 0} open`);
    case 'discovery.started': return L('从 Muse 候选开始研究', 'Started from a Muse candidate');
    case 'chat.answered': return L('回答了你的提问', 'Answered your question');
    case 'run.continued': return L(`你继续了研究：${stateLabel(p.from)} → ${stateLabel(p.to)}`, `Continued by you: ${p.from} → ${p.to}`);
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

/** Infer human-readable phase and clean snippet from a live streaming JSON/prose buffer without layout jitter. */
function summarizeStream(raw: string): { phase: string; bytes: number; lines: number; snippet: string } {
  const bytes = raw.length;
  const lines = raw ? raw.split('\n').length : 0;
  const fieldPhases: Array<[RegExp, [string, string]]> = [
    [/"verdictOnStatement"|"verdict"\s*:/, ['正在汇总结论与判定', 'Finalizing verdict']],
    [/"unresolvedObligations"|"knownLimitations"\s*:/, ['正在整理未解决项与局限', 'Listing open obligations & limitations']],
    [/"computationsRequested"|"sympy"|"Rational\(/, ['正在编写 SymPy 验证脚本', 'Writing SymPy verification script']],
    [/"leanProof"|"leanStatement"|"theorem\s+/, ['正在编写 Lean 4 形式化代码', 'Writing Lean 4 formalization']],
    [/"issues"\s*:\s*\[/, ['正在逐条检查审稿问题', 'Checking review issues']],
    [/"proofLatex"|"proof"\s*:/, ['正在撰写证明推导', 'Drafting proof derivation']],
    [/"steps"|"lemmas"|"subproblems"\s*:/, ['正在整理引理与证明步骤', 'Structuring lemmas and steps']],
    [/"restatement"|"summary"|"definitions"\s*:/, ['正在梳理题面与思路', 'Summarizing problem & strategy']],
  ];
  let phase = L('正在思考并生成内容', 'Thinking and generating output');
  let bestIdx = -1;
  for (const [re, label] of fieldPhases) {
    const matches = [...raw.matchAll(new RegExp(re.source, 'g'))];
    const last = matches.at(-1);
    if (last && (last.index ?? -1) > bestIdx) {
      bestIdx = last.index ?? -1;
      phase = L(label[0], label[1]);
    }
  }
  const clean = raw
    .slice(-600)
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/[{}[\]]/g, ' ')
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s.length > 6 && !/^"[a-zA-Z0-9_]+"?\s*:?$/.test(s));
  const snippet = clean.slice(-2).join(' · ').slice(0, 180);
  return { phase, bytes, lines, snippet };
}

/** What is happening right now: internal step, model, elapsed time, stable live summary, recent sub-steps. */
export function NowActivity({ r, events, agent }: { r: any; events: LiveEvent[]; agent: Record<string, AgentEvent[]> }) {
  const lastStart = [...events].reverse().find((e) => e.type === 'node.started');
  const finished = lastStart && events.some((e) => e.seq > lastStart.seq && (e.type === 'node.finished' || e.type === 'node.failed') && (e.payload?.node ?? e.node) === lastStart.payload?.node);
  const active = r.running && lastStart && !finished ? lastStart : null;
  const [now, setNow] = useState(Date.now());
  const [showRaw, setShowRaw] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  useEffect(() => { if (!active) return; const h = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(h); }, [active]);
  const live = useMemo(() => {
    if (!active) return '';
    const evs = (agent[active.payload.slot] ?? []).filter((x) => x.node === active.payload.node);
    // Only take chunks from the latest session/attempt so an earlier failed provider's message never bleeds through.
    let startIdx = 0;
    for (let i = evs.length - 1; i >= 0; i--) {
      if (evs[i]!.event?.type === 'session') { startIdx = i + 1; break; }
    }
    return evs.slice(startIdx).map((x) => x.event.text ?? x.event.message ?? '').join('');
  }, [active, agent]);
  const summary = useMemo(() => summarizeStream(live), [live]);
  const outRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showRaw && autoScroll && outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
  }, [live, showRaw, autoScroll]);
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
          {active.payload.objective && (
            <div className="mt-2 space-y-1 break-words text-[12.5px] text-ink-2">
              <p><strong>{L('本次目标', 'Target')}</strong> · {active.payload.objective.target}</p>
              <p><strong>{L('验收条件', 'Acceptance criterion')}</strong> · {active.payload.objective.criterion}</p>
            </div>
          )}
          <div className="mt-3 rounded-[10px] border border-line bg-panel-2 px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
                <Badge tone="run">{summary.phase}</Badge>
                {summary.bytes > 0 && <span className="mono text-[11.5px] text-ink-3">{(summary.bytes / 1024).toFixed(1)} KB</span>}
              </div>
              <button
                type="button"
                onClick={() => setShowRaw((v) => !v)}
                className="text-[11.5px] text-ink-3 hover:text-ink"
              >
                {showRaw ? L('收起原始流', 'Hide raw stream') : L('查看原始流', 'Show raw stream')}
              </button>
            </div>
            <p className="mt-2 h-[38px] overflow-hidden text-[12px] leading-[19px] text-ink-2 line-clamp-2">
              {summary.snippet || L('模型正在后台推理，尚未吐出可读片段（部分模型在最后一次性返回）。', 'Model is reasoning; no readable fragment yet (some models return at the end).')}
            </p>
            {showRaw && (
              <div className="mt-2.5 border-t border-line pt-2">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-ink-3">
                  <span>{L('原始输出流（固定高度，不晃动页面）', 'Raw output stream (fixed height)')}</span>
                  <button type="button" onClick={() => setAutoScroll((v) => !v)} className="hover:text-ink">
                    {autoScroll ? L('暂停自动滚动', 'Pause scroll') : L('恢复自动滚动', 'Resume scroll')}
                  </button>
                </div>
                <div ref={outRef} className="mono h-[190px] overflow-y-auto whitespace-pre-wrap rounded-[8px] border border-line bg-panel p-2.5 text-[11.5px] leading-relaxed text-ink-2">
                  {live.slice(-4000) || L('暂无输出…', 'No output yet…')}
                </div>
              </div>
            )}
          </div>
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
        <dt className="text-ink-3">{L('求证方式', 'Provers')}</dt><dd>{data.policy.solverStrategy === 'escalate' ? L('一次一位', 'One at a time') : L('多位同时独立求证', 'In parallel')}</dd>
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

/** Clear mathematical progress scorecard: what is proved, what is still blocking full proof, and structural distance. */
export function ProofProgressCard({ id }: { id: string }) {
  const { data } = useResource<any>(`/research/${id}/proof-status`, 6000);
  const [expanded, setExpanded] = useState(false);
  if (!data || !data.hasCandidate) return null;

  const tierTone = data.tier === 'complete' ? 'ok' : data.tier === 'refuted' ? 'bad' : data.tier === 'almost' ? 'run' : 'warn';
  const barColor = data.tier === 'complete' ? 'bg-ok' : data.tier === 'refuted' ? 'bg-bad' : data.tier === 'almost' ? 'bg-accent' : 'bg-warn';
  const verdictLabel: Record<string, [string, string]> = {
    PROVED: ['声称已证', 'Claimed proved'],
    PARTIAL: ['部分成果', 'Partial proof'],
    DISPROVED: ['已证伪', 'Disproved'],
    UNRESOLVED: ['尚未解决', 'Unresolved'],
  };
  const v = data.verdictOnStatement ? verdictLabel[data.verdictOnStatement] : null;
  const provedItems: Array<{ key: string; label?: string; text: string }> = data.proved.length
    ? data.proved.map((s: any) => ({ key: s.id, label: s.id, text: s.statement }))
    : (data.approaches ?? []).map((a: any, i: number) => ({ key: `a_${i}`, label: a.approach, text: a.outcome }));
  const gapItems: Array<{ key: string; badge: string; tone: 'bad' | 'warn'; title: string; text: string }> = [
    ...(data.blockingIssues ?? []).map((b: any, i: number) => ({
      key: `iss_${i}`,
      badge: b.severity === 'CRITICAL' ? L('致命缺口', 'Critical') : L('主要缺口', 'Major'),
      tone: (b.severity === 'CRITICAL' ? 'bad' : 'warn') as 'bad' | 'warn',
      title: b.location,
      text: b.description,
    })),
    ...(data.obligations ?? []).map((o: string, i: number) => ({
      key: `ob_${i}`,
      badge: L('未证义务', 'Open'),
      tone: 'warn' as const,
      title: '',
      text: o,
    })),
    ...(!data.blockingIssues?.length && !data.obligations?.length ? (data.unproved ?? []).map((u: any) => ({
      key: `u_${u.id}`,
      badge: L('未证步骤', 'Unproved'),
      tone: 'warn' as const,
      title: u.id,
      text: u.statement,
    })) : []),
  ];

  const limit = expanded ? 12 : 3;
  const hasMore = provedItems.length > 3 || gapItems.length > 3;

  return (
    <section className="rounded-[14px] border border-line bg-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[14.5px] font-semibold text-ink">{L('证明进展与差距', 'Proof progress & remaining gaps')}</h3>
          {v && <Badge tone={tierTone}>{L(v[0], v[1])}</Badge>}
          {data.reviewVerdict && <Badge tone={data.reviewVerdict === 'PASS' ? 'ok' : data.reviewVerdict === 'REJECT' ? 'bad' : 'warn'}>{L('最新审稿：', 'Review: ')}{data.reviewVerdict}</Badge>}
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-[11.5px] text-ink-3" title={L('基于已证步骤与审稿阻塞项计算的结构完成度，不是解出概率', 'Structural completion based on proved steps and blocking issues; not a solving probability')}>
            {L('结构完成度', 'Structural')}
          </span>
          <span className="h-[6px] w-[96px] overflow-hidden rounded-full bg-panel-2">
            <span className={cn('block h-full rounded-full transition-all', barColor)} style={{ width: `${Math.max(4, data.pct)}%` }} />
          </span>
          <span className="mono text-[12.5px] font-semibold text-ink">{data.pct}%</span>
        </div>
      </div>

      <p className="mt-2 text-[13px] leading-relaxed text-ink-2">{data.headline}</p>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="min-w-0 rounded-[10px] border border-line bg-panel-2/60 p-3.5 [overflow-wrap:anywhere] [&_.katex-display]:overflow-x-auto">
          <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ok">
            <CheckCircle2 size={14} />
            <span>{L(`已证出 / 已推进（${provedItems.length}）`, `Established / progressed (${provedItems.length})`)}</span>
          </div>
          {provedItems.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-2 text-[12.5px] leading-relaxed text-ink-2">
              {provedItems.slice(0, limit).map((it) => (
                <li key={it.key} className="border-b border-line/60 pb-1.5 last:border-0 last:pb-0">
                  {it.label && <span className="mono mr-1.5 font-medium text-ink">{it.label}</span>}
                  <Tex>{it.text}</Tex>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[12px] text-ink-3">{L('当前候选还没有标记为已证出的独立步骤。', 'No standalone proved steps recorded yet.')}</p>
          )}
        </div>

        <div className="min-w-0 rounded-[10px] border border-line bg-panel-2/60 p-3.5 [overflow-wrap:anywhere] [&_.katex-display]:overflow-x-auto">
          <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-warn">
            <AlertTriangle size={14} />
            <span>{L(`离完全证明还差（${gapItems.length}）`, `Still blocking full proof (${gapItems.length})`)}</span>
          </div>
          {gapItems.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-2 text-[12.5px] leading-relaxed text-ink-2">
              {gapItems.slice(0, limit).map((g) => (
                <li key={g.key} className="border-b border-line/60 pb-1.5 last:border-0 last:pb-0">
                  <div className="mb-0.5 flex items-center gap-1.5">
                    <Badge tone={g.tone}>{g.badge}</Badge>
                    {g.title && <span className="mono truncate text-[11.5px] font-medium text-ink">{g.title}</span>}
                  </div>
                  <Tex>{g.text}</Tex>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[12px] text-ok">{L('目前没有未关闭的严重数学缺口。', 'No blocking mathematical gaps open.')}</p>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="flex items-center gap-3 text-ink-3">
          <button type="button" onClick={() => go(`r/${id}/proof`)} className="text-accent hover:underline">{L('看完整证明结构', 'Full proof graph')}</button>
          <button type="button" onClick={() => go(`r/${id}/reviews`)} className="text-accent hover:underline">{L('看详细审稿意见', 'Detailed reviews')}</button>
        </div>
        {hasMore && (
          <button type="button" onClick={() => setExpanded((v) => !v)} className="text-ink-3 hover:text-ink">
            {expanded ? L('收起部分条目', 'Show less') : L('展开全部条目', 'Show all')}
          </button>
        )}
      </div>
    </section>
  );
}

/** Action workbench when a study stops in PARTIAL_RESULT / STAGNATED / BUDGET_EXCEEDED / FAILED: show what AI can still do, guide AI to continue, or commit partial results to Git. */
export function StuckRecoveryPanel({ id, r, onOpenChat, onDone }: { id: string; r: any; onOpenChat: () => void; onDone: () => void }) {
  const [guidance, setGuidance] = useState('');
  const [target, setTarget] = useState<'repair' | 'prove' | 'plan'>(() => (r.working?.selectedCandidate ? 'repair' : 'prove'));
  const [selectedOpt, setSelectedOpt] = useState<string>();
  const [solverKey, setSolverKey] = useState('');
  const [solverEffort, setSolverEffort] = useState<string>();
  const choices = useModelChoices().filter((c) => c.billing !== 'manual');
  const currentSolver = ((r.config?.slots ?? []) as Slot[]).find((s) => s.role === 'solver');
  const pickedSolver = choices.find((c) => c.key === solverKey);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [aiSuggest, setAiSuggest] = useState<{
    diagnosis: string;
    feasibility?: 'VIABLE' | 'NARROW_SUBPROBLEM' | 'STOP_AND_SALVAGE';
    honestVerdict?: string;
    salvage?: { worthPublishing: 'YES_AS_NOTE' | 'NEEDS_NARROWING' | 'NO_ARCHIVE_ONLY'; summary: string; narrowedTitle?: string; narrowedStatement?: string };
    model?: string;
    options: Array<{ id: string; badge: string; title: string; summary: string; target: 'repair' | 'prove' | 'plan'; guidance: string; source: 'local' | 'ai'; recommended?: boolean }>;
  }>();
  const [aiBusy, setAiBusy] = useState(false);
  const [aiErr, setAiErr] = useState<string>();
  const [spinBusy, setSpinBusy] = useState(false);
  const [fetchBusy, setFetchBusy] = useState<string>();
  const [fetchMsg, setFetchMsg] = useState<{ ok: boolean; text: string }>();
  const [gitBusy, setGitBusy] = useState(false);
  const [gitMsg, setGitMsg] = useState<{ ok: boolean; text: string; url?: string }>();
  const { data: localNext } = useResource<{ diagnosis: string; options: Array<{ id: string; badge: string; title: string; summary: string; target: 'repair' | 'prove' | 'plan'; guidance: string; source: 'local' | 'ai'; recommended?: boolean }> }>(`/research/${id}/next-options`, 0);
  useEffect(() => {
    if (selectedOpt || guidance.trim()) return;
    const rec = localNext?.options.find((o) => o.recommended);
    if (rec) setTarget(rec.target);
  }, [localNext, selectedOpt, guidance]);
  const { data: syncStatus, reload: reloadSync } = useResource<any>('/github-sync/status', 0);
  const { data: syncJobs, reload: reloadJobs } = useResource<any[]>('/github-sync/jobs', 0);

  const activeNext = aiSuggest ?? localNext;
  const studyJobs = (syncJobs ?? []).filter((j) => j.research_id === id);
  const latestJob = studyJobs[0];
  const cfg = syncStatus?.config;
  const bound = !!cfg?.bound;

  const pickOption = (o: { id: string; target: 'repair' | 'prove' | 'plan'; guidance: string }) => {
    setSelectedOpt(o.id);
    setTarget(o.target);
    setGuidance(o.guidance);
  };

  const askAiOptions = async () => {
    setAiBusy(true); setAiErr(undefined);
    try {
      const res = await api<any>(`/research/${id}/suggest-next`, { method: 'POST', json: {} });
      setAiSuggest(res);
    } catch (e) { setAiErr((e as Error).message); } finally { setAiBusy(false); }
  };

  const fetchArxivExcerpt = async (arxivId: string, opt: { id: string; title: string; summary: string; target: 'repair' | 'prove' | 'plan' }) => {
    setFetchBusy(arxivId); setFetchMsg(undefined);
    try {
      const res = await api<any>(`/research/${id}/fetch-arxiv`, { json: { arxivId, hint: `${opt.title} ${opt.summary}` } });
      setSelectedOpt(opt.id);
      setTarget(opt.target);
      setGuidance(`以下为已从 ${res.url} 拉取的 arXiv:${res.arxivId} ${res.fullTextAvailable ? '全文相关段落' : '摘要'}（请据此严格核对并补齐审稿指出的公式/引理缺口）：\n\n${res.excerpt}`);
      setFetchMsg({ ok: true, text: res.fullTextAvailable ? L(`已拉取 arXiv:${res.arxivId} 全文相关段落并填入下方指导框，可直接点「带着指导继续研究」。`, `Fetched arXiv:${res.arxivId} full-text excerpt into guidance box.`) : L(`该论文暂无 HTML 全文，已拉取 arXiv:${res.arxivId} 摘要填入下方（如需正文公式可点链接打开 PDF 复制）。`, `No HTML full text; fetched abstract from arXiv:${res.arxivId}.`) });
    } catch (e) { setFetchMsg({ ok: false, text: (e as Error).message }); } finally { setFetchBusy(undefined); }
  };

  const continueRun = async () => {
    setBusy(true); setErr(undefined);
    try {
      if (pickedSolver) {
        const eff = solverEffort && pickedSolver.efforts.includes(solverEffort)
          ? solverEffort
          : pickedSolver.efforts.includes('high') ? 'high' : pickedSolver.efforts.at(-1);
        const nextModel = pickedSolver.effortInId && eff ? `${pickedSolver.base}-${eff}` : pickedSolver.base;
        const nextEffort = pickedSolver.effortInId ? undefined : eff;
        const slots = ((r.config?.slots ?? []) as Slot[]).map((s) => (
          s.role === 'solver'
            ? { ...s, provider: pickedSolver.provider, model: nextModel, effort: nextEffort }
            : s
        ));
        await api(`/research/${id}/slots`, { method: 'PUT', json: { slots } });
      }
      await api(`/research/${id}/continue`, { json: { target, guidance: guidance.trim() || undefined, extraRepairs: 5, extraRounds: 5 } });
      setGuidance('');
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const commitAndPush = async () => {
    setGitBusy(true); setGitMsg(undefined);
    try {
      let job = latestJob && ['PENDING', 'AWAITING_APPROVAL', 'FAILED', 'BLOCKED'].includes(String(latestJob.status)) ? latestJob : null;
      if (!job) {
        job = await api<any>('/github-sync/enqueue', { json: { researchId: id, milestone: 'research-summary', title: `Partial results: ${String(r.title ?? id).slice(0, 120)}` } });
      }
      if (!job?.id) {
        setGitMsg({ ok: false, text: L('没有可提交的新改动（可能已经同步过相同内容）。', 'No new changes to commit (identical content may already be synced).') });
      } else {
        const res = await api<any>(`/github-sync/jobs/${job.id}/commit-and-push`, { method: 'POST', json: {} });
        if (res.status === 'PUSHED' || res.status === 'PR_OPENED') {
          setGitMsg({ ok: true, text: L(`已提交并推送到 ${res.repo} (${res.branch})${res.commit_sha ? ` · ${String(res.commit_sha).slice(0, 7)}` : ''}`, `Committed & pushed to ${res.repo} (${res.branch})${res.commit_sha ? ` · ${String(res.commit_sha).slice(0, 7)}` : ''}`), url: res.pr_url ?? undefined });
        } else if (res.status === 'DUPLICATE') {
          setGitMsg({ ok: true, text: L('当前成果已经和远端研究分支一致，无需重复提交。', 'Current results already match the remote research branch.') });
        } else {
          setGitMsg({ ok: false, text: `${res.status}${res.error ? `：${res.error}` : ''}` });
        }
      }
      reloadJobs(); reloadSync(); onDone();
    } catch (e) { setGitMsg({ ok: false, text: (e as Error).message }); } finally { setGitBusy(false); }
  };

  const spinOffNarrowed = async (mode: 'exploratory' | 'strict-formal') => {
    const sal = aiSuggest?.salvage;
    if (!sal?.narrowedTitle || !sal?.narrowedStatement) return;
    setSpinBusy(true); setAiErr(undefined);
    try {
      const created = await api<{ id: string }>('/research', {
        json: { title: sal.narrowedTitle, statement: sal.narrowedStatement, mode, autoStart: true },
      });
      if (created?.id) go(`r/${created.id}`);
    } catch (e) { setAiErr((e as Error).message); } finally { setSpinBusy(false); }
  };

  const continueDirect = async (directTarget: 'manuscript' | 'lean') => {
    setBusy(true); setErr(undefined);
    try {
      await api(`/research/${id}/continue`, { json: { target: directTarget, extraRepairs: 5, extraRounds: 5 } });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const leanBlockedOnly = r.state === 'PARTIAL_RESULT' && !!r.working?.selectedCandidate && !r.working?.formal?.verified && ((r.working?.formalAttempts ?? 0) > 0 || !!r.working?.formal?.aligned);

  const modes: Array<{ id: 'repair' | 'prove' | 'plan'; zh: string; en: string; descZh: string; descEn: string }> = [
    { id: 'repair', zh: '继续修复 (+5 次)', en: 'Continue repair (+5)', descZh: '保留现有证明草稿，按你的指导继续修', descEn: 'Keep current draft, repair with your hint' },
    { id: 'prove', zh: '换思路重新求证', en: 'Fresh proof attempt', descZh: '用你的新方向开一轮新求证', descEn: 'Start a fresh proving round with your direction' },
    { id: 'plan', zh: '按指导重新规划', en: 'Re-plan from scratch', descZh: '让 Planner 按你的方向重拆子问题', descEn: 'Re-decompose subproblems with your guidance' },
  ];
  const modeTag = (m: 'repair' | 'prove' | 'plan') => (m === 'repair' ? L('继续修复', 'Repair') : m === 'prove' ? L('重新求证', 'Re-prove') : L('重新规划', 'Re-plan'));

  return (
    <div className="mt-4 flex flex-col gap-4 border-t border-line pt-4">
      {leanBlockedOnly && (
        <div className="rounded-[11px] border border-ok/40 bg-panel p-4">
          <div className="text-[13px] font-semibold text-ok">{L('好消息：数学证明已通过审稿（0 未解缺口），只是卡在 Lean 4 形式化！', 'Good news: the mathematical proof passed review (0 open issues) — only Lean 4 formalization stalled.')}</div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">
            {L('复杂图论/组合博弈在 Lean 4 里从零形式化很重。你可以直接跳过 Lean 4（转为探索模式），立刻进入写标准期刊论文 → 终审 → Muse 原创性核查，先看这篇到底能不能发表！', 'Formalizing complex graph/game theory in Lean 4 is heavy. You can skip Lean 4 (switch to exploratory mode) to write the AMS-style paper, run final review, and run the novelty audit right now.')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void continueDirect('manuscript')}>
              <Play size={13} /> {L('跳过 Lean 4，直接写论文 + 终审 + 查原创度（推荐）', 'Skip Lean 4 → Write paper, final review & novelty audit')}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void continueDirect('lean')}>
              {L('继续重试 Lean 4 验证（+4 次）', 'Retry Lean 4 verification (+4)')}
            </Button>
          </div>
        </div>
      )}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13px] font-semibold text-ink">{L('1. AI 还能怎么做（点选方案或自己写指导）', '1. What the AI can still do (pick an option or write guidance)')}</div>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" disabled={aiBusy} onClick={() => void askAiOptions()}>
              <Sparkles size={13} /> {aiBusy ? L('AI 评估中…', 'Analyzing…') : aiSuggest ? L('重新评估破局与发表价值', 'Re-assess feasibility & salvage') : L('让 AI 评估：还有没有路 / 能否整理发表', 'Ask AI: any path left or salvage to publish?')}
            </Button>
            <Button size="sm" variant="ghost" onClick={onOpenChat}><MessageSquare size={13} /> {L('打开对话框讨论', 'Open chat')}</Button>
          </div>
        </div>
        {aiErr && <p className="mt-1.5 text-[12px] text-bad">{aiErr}</p>}
        {fetchMsg && <p className={cn('mt-1.5 text-[12px]', fetchMsg.ok ? 'text-ok' : 'text-bad')}>{fetchMsg.text}</p>}
        {aiSuggest && (aiSuggest.honestVerdict || aiSuggest.salvage) && (
          <div className="mt-2.5 rounded-[11px] border border-line bg-panel p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-ink">{L('AI 导师坦诚评估', 'Candid AI Advisor Verdict')}</span>
              {aiSuggest.feasibility && (
                <Badge tone={aiSuggest.feasibility === 'VIABLE' ? 'ok' : aiSuggest.feasibility === 'NARROW_SUBPROBLEM' ? 'accent' : 'warn'}>
                  {aiSuggest.feasibility === 'VIABLE'
                    ? L('仍有可行破局路线', 'Viable path remains')
                    : aiSuggest.feasibility === 'NARROW_SUBPROBLEM'
                      ? L('建议收窄成可证新命题', 'Narrow to a provable subproblem')
                      : L('建议止损并整理现有成果', 'Stop & salvage partial results')}
                </Badge>
              )}
            </div>
            {aiSuggest.honestVerdict && <p className="mt-2 text-[12.5px] leading-relaxed text-ink-2">{aiSuggest.honestVerdict}</p>}
            {aiSuggest.salvage && (
              <div className="mt-2.5 rounded-[9px] border border-line bg-panel-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-ink">{L('现有成果整理与发表建议', 'Salvage & publishability')}</span>
                  <Badge tone={aiSuggest.salvage.worthPublishing === 'YES_AS_NOTE' ? 'ok' : aiSuggest.salvage.worthPublishing === 'NEEDS_NARROWING' ? 'accent' : 'plain'}>
                    {aiSuggest.salvage.worthPublishing === 'YES_AS_NOTE'
                      ? L('可整理成短注发表', 'Publishable as note')
                      : aiSuggest.salvage.worthPublishing === 'NEEDS_NARROWING'
                        ? L('收窄命题后可冲发表', 'Publishable after narrowing')
                        : L('建议归档为研究笔记', 'Archive as notes')}
                  </Badge>
                </div>
                <p className="mt-1.5 text-[12px] leading-relaxed text-ink-2">{aiSuggest.salvage.summary}</p>
                {aiSuggest.salvage.narrowedTitle && aiSuggest.salvage.narrowedStatement && (
                  <div className="mt-2.5 border-t border-line pt-2.5">
                    <div className="text-[11.5px] font-medium text-ink-3">{L('建议直接独立出来的新命题：', 'Suggested narrowed theorem to spin off:')}</div>
                    <div className="mt-1 text-[12.5px] font-semibold text-ink">{aiSuggest.salvage.narrowedTitle}</div>
                    <p className="mt-1 text-[12px] leading-relaxed text-ink-2"><Tex>{aiSuggest.salvage.narrowedStatement}</Tex></p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button size="sm" variant="primary" disabled={spinBusy} onClick={() => void spinOffNarrowed('strict-formal')}>
                        {spinBusy ? L('正在创建…', 'Creating…') : L('用这个收窄命题新建研究（严格 Lean 4）', 'Start narrowed study (Strict Lean 4)')}
                      </Button>
                      <Button size="sm" variant="outline" disabled={spinBusy} onClick={() => void spinOffNarrowed('exploratory')}>
                        {L('用这个收窄命题新建研究（探索模式）', 'Start narrowed study (Exploratory)')}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {activeNext && (
          <div className="mt-2.5 flex flex-col gap-2">
            <p className="text-[12.5px] leading-relaxed text-ink-2">
              {activeNext.diagnosis}
              {aiSuggest?.model && <span className="mono ml-2 text-[11px] text-ink-3">({aiSuggest.model})</span>}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activeNext.options.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => pickOption(o)}
                  className={cn(
                    'rounded-[10px] border p-3 text-left transition',
                    selectedOpt === o.id ? 'border-ink bg-panel shadow-xs ring-1 ring-ink' : o.recommended ? 'border-accent/60 bg-panel hover:border-accent' : 'border-line bg-panel hover:border-ink-3',
                  )}
                >
                  <div className="flex items-center gap-1.5">
                    <Badge tone={o.recommended ? 'ok' : o.source === 'ai' ? 'accent' : 'plain'}>{o.badge}</Badge>
                    <span className="ml-auto text-[11px] text-ink-3">{modeTag(o.target)}</span>
                  </div>
                  <div className="mt-1.5 text-[13px] font-semibold leading-snug text-ink">{o.title}</div>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-2">{o.summary}</p>
                  {(() => {
                    const m = /arXiv:(\d{4}\.\d{4,5}(?:v\d+)?)/i.exec(`${o.title} ${o.summary} ${o.guidance}`);
                    if (!m) return null;
                    const aid = m[1]!;
                    return (
                      <div className="mt-2 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        <Button size="sm" variant="outline" disabled={!!fetchBusy} onClick={() => void fetchArxivExcerpt(aid, o)}>
                          {fetchBusy === aid ? L('正在拉取 arXiv 原文…', 'Fetching arXiv…') : L(`自动拉取 arXiv:${aid} 原文并填入`, `Auto-fetch arXiv:${aid}`)}
                        </Button>
                        <a href={`https://arxiv.org/abs/${aid}`} target="_blank" rel="noreferrer" className="text-[11.5px] text-accent hover:underline">
                          {L('打开 arXiv', 'Open arXiv')}
                        </a>
                      </div>
                    );
                  })()}
                </button>
              ))}
            </div>
          </div>
        )}
        <textarea
          className={cn(fieldClass, 'mt-2.5 min-h-[72px] resize-y text-[13px]')}
          value={guidance}
          onChange={(e) => { setGuidance(e.target.value); setSelectedOpt(undefined); }}
          placeholder={L('点上面任意方案会自动填好指导，你也可以直接修改或手写方向…', 'Click any option above to prefill guidance, or write your own…')}
        />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setTarget(m.id)}
              title={L(m.descZh, m.descEn)}
              className={cn('rounded-[8px] border px-2.5 py-1 text-[12px] transition', target === m.id ? 'border-ink bg-ink text-bg font-medium' : 'border-line bg-panel text-ink-2 hover:text-ink')}
            >
              {L(m.zh, m.en)}
            </button>
          ))}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-[9px] border border-line bg-panel px-3 py-2">
          <span className="text-[12px] font-medium text-ink-2">{L('换模型接力证明', 'Hand off solver')}</span>
          <div className="min-w-[200px] flex-1">
            <SelectMenu
              ariaLabel={L('接力求解模型', 'Solver model')}
              value={solverKey}
              options={[
                { value: '', label: L(`保持当前（${currentSolver?.model ?? currentSolver?.provider ?? '默认'}）`, `Keep current (${currentSolver?.model ?? currentSolver?.provider ?? 'default'})`) },
                ...choices.map((c) => ({ value: c.key, label: c.label, group: c.group })),
              ]}
              onChange={(v) => { setSolverKey(v); setSolverEffort(undefined); }}
            />
          </div>
          {pickedSolver && pickedSolver.efforts.length > 0 && (
            <div className="w-[108px]">
              <SelectMenu
                ariaLabel={L('推理强度', 'Effort')}
                value={solverEffort ?? (pickedSolver.efforts.includes('high') ? 'high' : pickedSolver.efforts.at(-1) ?? '')}
                options={pickedSolver.efforts.map((x) => ({ value: x, label: x }))}
                onChange={(v) => setSolverEffort(v)}
              />
            </div>
          )}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button variant="primary" className="h-[34px] px-4" disabled={busy} onClick={() => void continueRun()}>
            <Play size={14} /> {pickedSolver
              ? L(`交给 ${pickedSolver.label} 接力继续`, `Hand off to ${pickedSolver.label}`)
              : guidance.trim() ? L('带着指导继续研究', 'Continue with guidance') : L('增加额度继续研究', 'Extend budget & continue')}
          </Button>
          {err && <span className="text-[12px] text-bad">{err}</span>}
        </div>
      </div>

      <div className="rounded-[10px] border border-line bg-panel px-3.5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            <GitCommitHorizontal size={15} className="text-ink-3" />
            <span>{L('2. 先把当前阶段性结果提交到 Git', '2. Commit current partial results to Git')}</span>
          </div>
          {bound && <span className="mono text-[11.5px] text-ink-3">{cfg.repo} · {cfg.researchBranch}</span>}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {bound ? (
            <>
              <Button size="sm" variant="outline" disabled={gitBusy} onClick={() => void commitAndPush()}>
                <GitCommitHorizontal size={13} />
                {gitBusy ? L('正在提交并推送…', 'Committing & pushing…') : latestJob?.status === 'AWAITING_APPROVAL' ? L('立即推送待审提交', 'Push awaiting commit') : latestJob?.status === 'BLOCKED' || latestJob?.status === 'FAILED' ? L('重试提交并推送到 Git', 'Retry commit & push') : L('打包并提交到 Git', 'Commit & push to Git')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => go('github')}>{L('打开 GitHub 同步页', 'Open GitHub Sync')}</Button>
              {latestJob && <Badge tone={latestJob.status === 'PUSHED' || latestJob.status === 'PR_OPENED' ? 'ok' : latestJob.status === 'FAILED' || latestJob.status === 'BLOCKED' ? 'bad' : 'warn'}>{latestJob.status}{latestJob.commit_sha ? ` · ${String(latestJob.commit_sha).slice(0, 7)}` : ''}</Badge>}
            </>
          ) : (
            <>
              <span className="text-[12.5px] text-ink-2">{L('还没有绑定 GitHub 研究仓库。', 'No GitHub research repository bound yet.')}</span>
              <Button size="sm" variant="outline" onClick={() => go('github')}>{L('去绑定 GitHub 仓库', 'Bind GitHub repo')}</Button>
            </>
          )}
        </div>
        {!gitMsg && latestJob?.error && ['BLOCKED', 'FAILED', 'CONFLICT'].includes(String(latestJob.status)) && (
          <p className="mt-2 text-[12px] text-bad">{L('上次同步被拦截：', 'Last sync blocked: ')}{latestJob.error}</p>
        )}
        {gitMsg && (
          <p className={cn('mt-2 text-[12px]', gitMsg.ok ? 'text-ok' : 'text-bad')}>
            {gitMsg.text}
            {gitMsg.url && <> · <a href={gitMsg.url} target="_blank" rel="noreferrer" className="underline">PR</a></>}
          </p>
        )}
      </div>
    </div>
  );
}

/** Conversation with the research (docked on the right of the study). */
export function StudyChatPanel({ id, r, onClose, onContinued }: { id: string; r: any; onClose: () => void; onContinued?: () => void }) {
  const { data, reload } = useResource<{ messages: any[]; guidance: Array<{ id: string; text: string; at: string }> }>(`/research/${id}/chat`, 0);
  const choices = useModelChoices().filter((c) => c.billing !== 'manual');
  const planner = (r.config.slots as Slot[]).find((s) => s.role === 'planner');
  const [key, setKey] = useState<string>(); const [effort, setEffort] = useState<string>();
  const choice = choices.find((c) => c.key === key) ?? choices.find((c) => c.provider === planner?.provider && (c.base === planner?.model || (c.effortInId && planner?.model?.startsWith(c.base ?? '')))) ?? choices[0];
  const [text, setText] = useState(''); const [asGuidance, setAsGuidance] = useState(false); const [err, setErr] = useState<string>();
  const [guidanceOpen, setGuidanceOpen] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const canContinue = !r.running && ['PARTIAL_RESULT', 'STAGNATED', 'BUDGET_EXCEEDED', 'FAILED', 'PAUSED'].includes(r.state);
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
  const continueWith = async (extraGuidance?: string) => {
    setContinuing(true); setErr(undefined);
    try {
      await api(`/research/${id}/continue`, { json: { target: r.working?.selectedCandidate ? 'repair' : 'prove', guidance: extraGuidance?.trim() || undefined, extraRepairs: 5, extraRounds: 5 } });
      reload();
      onContinued?.();
    } catch (x) { setErr((x as Error).message); } finally { setContinuing(false); }
  };
  return (
    <aside className="flex h-full w-[400px] shrink-0 flex-col border-l border-line bg-panel max-[1100px]:fixed max-[1100px]:inset-y-0 max-[1100px]:right-0 max-[1100px]:z-40 max-[1100px]:w-[min(420px,100vw)] max-[1100px]:shadow-[var(--shadow)]">
      <header className="flex min-h-[56px] items-center gap-2 border-b border-line px-4">
        <MessageSquare size={15} className="text-ink-3" /><h2 className="flex-1 text-[14px] font-semibold text-ink">{L('和研究对话', 'Talk to the research')}</h2>
        <button aria-label={L('关闭', 'Close')} onClick={onClose} className="rounded-[8px] p-1.5 text-ink-3 hover:bg-panel-2 hover:text-ink"><X size={15} /></button>
      </header>
      {(data?.guidance ?? []).length > 0 && (
        <div className="shrink-0 border-b border-line px-4 py-2.5">
          <button
            type="button"
            onClick={() => setGuidanceOpen((v) => !v)}
            className="flex w-full items-center gap-1.5 text-left text-[12px] font-medium text-ink-2 hover:text-ink"
          >
            {guidanceOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>{L(`正在生效的研究指导（${data!.guidance.length} 条）`, `Active guidance (${data!.guidance.length})`)}</span>
            <span className="ml-auto text-[11px] font-normal text-ink-3">{guidanceOpen ? L('收起', 'Hide') : L('展开查看', 'Show')}</span>
          </button>
          {guidanceOpen && (
            <ul className="mt-2 flex max-h-[160px] flex-col gap-1.5 overflow-y-auto pr-1">
              {data!.guidance.map((g) => (
                <li key={g.id} className="flex items-start gap-2 rounded-[8px] border border-line bg-panel-2/60 px-2.5 py-1.5 text-[12px] text-ink">
                  <span className="min-w-0 flex-1 break-words"><Tex>{g.text}</Tex></span>
                  <button className="shrink-0 text-[11px] text-ink-3 hover:text-bad" onClick={() => void api(`/research/${id}/guidance/${g.id}`, { method: 'DELETE' }).then(reload)}>{L('移除', 'Remove')}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {canContinue && (
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5" style={{ background: 'color-mix(in oklab, var(--warn) 7%, var(--panel))' }}>
          <span className="text-[12px] text-ink-2">{L('研究已停下，讨论完可以直接带着指导继续跑。', 'Study stopped — continue with guidance when ready.')}</span>
          <Button size="sm" variant="primary" disabled={continuing} onClick={() => void continueWith()}><RotateCcw size={12} /> {L('继续跑', 'Continue')}</Button>
        </div>
      )}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {!(data?.messages ?? []).length && <p className="text-[13px] leading-relaxed text-ink-3">{L('可以问它这一步卡在哪、某个引理为什么不成立、下一步该试什么；勾上“作为研究指导”后，后续每一步模型都会看到；研究停住时可以直接点「继续跑」带着你的指导接着推。', 'Ask where it is stuck, why a lemma fails, or what to try next. Tick “As guidance” so later steps see it, and click Continue to resume a stopped study with your guidance.')}</p>}
        {(data?.messages ?? []).map((m) => (
          <div key={m.id} className={cn('mb-3 flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-[92%] rounded-[12px] px-3.5 py-2.5 text-[13.5px] leading-relaxed', m.role === 'user' ? 'bg-ink text-bg' : 'border border-line bg-panel-2 text-ink')}>
              {m.status === 'pending' ? <span className="breathe text-ink-3">{L('思考中…', 'Thinking…')}</span> : m.status === 'failed' ? <span className="text-bad">{m.error}</span> : <Tex>{String(m.text)}</Tex>}
              {m.role === 'user' && m.guidance ? <div className="mt-1 text-[11px] opacity-70">{L('已作为研究指导', 'Added as guidance')}</div> : null}
              {m.role === 'assistant' && m.status === 'done' && (
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-ink-3">
                  <span className="mono">{m.model ?? m.provider}</span>
                  <button className="hover:text-ink" onClick={() => void api(`/research/${id}/guidance`, { json: { text: String(m.text).slice(0, 4000) } }).then(reload)}>{L('采纳为研究指导', 'Use as guidance')}</button>
                  {canContinue && <button className="font-medium text-accent hover:underline" disabled={continuing} onClick={() => void continueWith(String(m.text).slice(0, 4000))}>{L('采纳并继续研究', 'Apply & continue')}</button>}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-line p-3">
        <div className="mb-2 grid grid-cols-[minmax(0,1fr)_112px] gap-2">
          <SelectMenu
            direction="up"
            ariaLabel={L('对话模型', 'Model')}
            value={choice?.key ?? ''}
            options={choices.map((c) => ({ value: c.key, label: c.label, group: c.group }))}
            onChange={(v) => setKey(v)}
          />
          <SelectMenu
            direction="up"
            ariaLabel={L('推理程度', 'Effort')}
            disabled={!choice?.efforts.length}
            value={effort ?? (choice?.efforts.includes('high') ? 'high' : choice?.efforts.at(-1) ?? '')}
            options={(choice?.efforts ?? []).map((x) => ({ value: x, label: x }))}
            onChange={(v) => setEffort(v)}
          />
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
