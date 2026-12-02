/**
 * MathLab 2.0 workspace pages (Phase 6): Mathematical Knowledge Bank, Benchmark Arena, Strategy Evolution Lab.
 * All data comes from the engine's records (knowledge banks, eval result files, strategy registry).
 */
import { useMemo, useState } from 'react';
import { BarChart3, Library, FlaskConical } from 'lucide-react';
import { api, useResource, fmtTime } from '../api';
import { Badge, Button, Code, Empty, KV, Panel, Tabs, Tex, cn } from '../ui';
import { L } from '../progress';

const field = 'rounded-[7px] border border-line bg-panel-2 px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent';
const pct = (x: number | null | undefined) => (x == null ? '—' : `${(100 * x).toFixed(1)}%`);

// ─── Knowledge Bank ─────────────────────────────────────────────────────────────
const BANKS = ['theorem', 'lemma', 'strategy', 'failure', 'frontier'] as const;
const BANK_LABEL: Record<(typeof BANKS)[number], [string, string]> = { theorem: ['定理库', 'Theorems'], lemma: ['引理库', 'Lemmas'], strategy: ['证法记录', 'Strategies'], failure: ['失败记录', 'Failures'], frontier: ['待解决', 'Frontier'] };

export function KnowledgePage() {
  const [bank, setBank] = useState<(typeof BANKS)[number]>('theorem');
  const [q, setQ] = useState('');
  const { data, reload } = useResource<any[]>(q.trim() ? `/knowledge/search?q=${encodeURIComponent(q)}&revoked=1` : `/knowledge/banks/${bank}`, 0);
  const [revoking, setRevoking] = useState<string>(); const [reason, setReason] = useState(''); const [msg, setMsg] = useState<string>();
  const doRevoke = async (id: string, undo: boolean) => {
    setMsg(undefined);
    try { await api(undo ? '/knowledge/unrevoke' : '/knowledge/revoke', { json: undo ? { nodeId: id } : { nodeId: id, reason } }); setRevoking(undefined); setReason(''); reload(); } catch (e) { setMsg((e as Error).message); }
  };
  const download = async () => { const d = await api('/knowledge/export'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })); a.download = 'mathlab-knowledge.json'; a.click(); };
  const statementLike = q.trim() || bank === 'theorem' || bank === 'lemma';
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-6 pb-2 pt-5">
        <div className="flex items-center gap-3"><h1 className="text-[20px] font-semibold tracking-tight">{L('数学知识库', 'Mathematical knowledge bank')}</h1>
          <input aria-label={L('搜索', 'Search')} className={cn(field, 'ml-auto w-[320px]')} placeholder={L('搜索命题（精确匹配优先）', 'Search statements (exact matches first)')} value={q} onChange={(e) => setQ(e.target.value)} />
          <Button variant="outline" size="sm" onClick={() => void download()}>{L('导出 JSON', 'Export JSON')}</Button></div>
        <p className="mt-1 text-[12px] text-ink-3">{L('“已验证”只收 Lean 证明或文献支持的结论；只经过 AI 审稿的放在“已审稿”。撤销后的结论不会再被复用。', '“Verified” holds only Lean-proved or source-backed results; AI-reviewed ones are marked “reviewed”. Revoked statements are never reused.')}</p>
        {!q.trim() && <Tabs className="mt-2" value={bank} onChange={setBank} tabs={BANKS.map((b) => ({ id: b, label: L(BANK_LABEL[b][0], BANK_LABEL[b][1]) }))} />}
      </header>
      {msg && <div className="px-6 py-1 text-[12px] text-bad">{msg}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
        {data && !data.length && <Empty icon={<Library size={20} />} title={L('这里还是空的', 'Nothing here yet')}>{L('研究运行后，确立的命题、证法记录和失败记录会出现在这里。', 'Established statements, strategy outcomes and failures appear here as studies run.')}</Empty>}
        {statementLike && (data ?? []).map((e) => (
          <div key={e.id} className={cn('mb-2 rounded-[9px] border border-line bg-panel p-3', e.revoked && 'opacity-60')}>
            <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
              <Badge tone={e.tier === 'verified' ? 'ok' : 'run'}>{e.tier === 'verified' ? L('已验证', 'verified') : L('已审稿', 'reviewed')}</Badge>
              <Badge tone="plain" mono>{e.level}</Badge><span className="font-medium">{e.label}</span><span className="mono text-ink-3">{e.kind} · {e.research_id}</span>
              {e.exact && <Badge tone="accent">{L('精确匹配', 'exact match')}</Badge>}
              {e.revoked && <Badge tone="bad">{L('已撤销', 'revoked')}: {e.revoked.reason}</Badge>}
              <span className="ml-auto">{e.revoked ? <Button size="sm" variant="ghost" onClick={() => void doRevoke(e.id, true)}>{L('恢复', 'Restore')}</Button> : <Button size="sm" variant="ghost" onClick={() => setRevoking(revoking === e.id ? undefined : e.id)}>{L('撤销', 'Revoke')}</Button>}</span>
            </div>
            <div className="mt-1.5 text-[13px]"><Tex>{e.statement}</Tex></div>
            {e.evidence && <div className="mono mt-1 text-[10.5px] text-ink-3">{e.evidence}</div>}
            {revoking === e.id && <div className="mt-2 flex gap-2"><input className={cn(field, 'flex-1')} placeholder={L('撤销原因（必填）', 'Reason (required)')} value={reason} onChange={(ev) => setReason(ev.target.value)} /><Button size="sm" variant="danger" disabled={!reason.trim()} onClick={() => void doRevoke(e.id, false)}>{L('确认撤销', 'Revoke')}</Button></div>}
          </div>
        ))}
        {!q.trim() && bank === 'strategy' && (data ?? []).length > 0 && (
          <table className="w-full text-[12px]"><thead className="text-left text-ink-3"><tr><th className="py-1">{L('领域', 'Domain')}</th><th>{L('证法', 'Strategy')}</th><th>{L('成功', 'Successes')}</th><th>{L('失败', 'Failures')}</th><th>{L('被推翻', 'Refuted')}</th><th>{L('未找到反例', 'No counterexample')}</th><th>{L('成功率（后验均值）', 'Success (posterior mean)')}</th></tr></thead>
            <tbody>{(data ?? []).map((s) => <tr key={`${s.domain}${s.strategy}`} className="border-t border-line"><td className="py-1">{s.domain}</td><td className="mono">{s.strategy}</td><td>{s.successes}</td><td>{s.failures}</td><td>{s.refuted}</td><td>{s.noCounterexample}</td><td className="mono">{pct(s.mean)}</td></tr>)}</tbody></table>
        )}
        {!q.trim() && bank === 'failure' && (data ?? []).map((f) => <div key={f.id} className="border-t border-line py-1.5 text-[12px]"><Badge tone={f.kind === 'refuted' ? 'bad' : 'warn'}>{f.kind}</Badge> <span className="font-medium">{f.label}</span> <span className="mono text-[10.5px] text-ink-3">{f.research_id} · {f.source}</span><div className="text-ink-2"><Tex>{f.detail}</Tex></div></div>)}
        {!q.trim() && bank === 'frontier' && (data ?? []).map((f) => <div key={f.id} className="border-t border-line py-1.5 text-[12px]"><Badge tone={f.status === 'NEEDS_REVERIFICATION' ? 'warn' : 'idle'}>{f.status}</Badge> <span className="font-medium">{f.label}</span> <span className="mono text-[10.5px] text-ink-3">{f.kind} · {f.research_id} · {L('开放路线', 'open routes')} {f.openRoutes} · {L('失败路线', 'failed')} {f.failedRoutes}</span><div><Tex>{f.statement}</Tex></div></div>)}
      </div>
    </div>
  );
}

// ─── Benchmark Arena ────────────────────────────────────────────────────────────
function RateBar({ p }: { p?: { rate: number | null; ci95: [number, number] | null } }) {
  if (!p || p.rate == null) return <span className="text-ink-3">—</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <svg width="120" height="10" aria-hidden><rect x="0" y="3" width="120" height="4" rx="2" fill="var(--line)" />{p.ci95 && <rect x={p.ci95[0] * 120} y="1" width={Math.max(1, (p.ci95[1] - p.ci95[0]) * 120)} height="8" rx="2" fill="color-mix(in oklab, var(--accent) 30%, transparent)" />}<rect x={p.rate * 120 - 1} y="0" width="2" height="10" fill="var(--accent)" /></svg>
      <span className="mono">{pct(p.rate)}</span>
    </span>
  );
}

export function ArenaPage() {
  const { data: runs } = useResource<any[]>('/arena/runs', 15000);
  const [a, setA] = useState<string>(); const [b, setB] = useState<string>();
  const { data: paired, error } = useResource<{ comparison: any; markdown: string }>(a && b ? `/arena/paired?a=${a}&b=${b}` : null, 0);
  const evals = (runs ?? []).filter((r) => r.kind === 'eval'); const trust = (runs ?? []).filter((r) => r.kind === 'trust');
  const pick = (id: string) => { if (!a || (a && b)) { setA(id); setB(undefined); } else if (id !== a) setB(id); };
  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
        <header><h1 className="text-[20px] font-semibold tracking-tight">{L('基准测试', 'Benchmark arena')}</h1>
          <p className="mt-0.5 text-[12.5px] text-ink-3">{L('结果来自 ~/.mathlab/eval 下的真实运行文件。解题率按全部题目计算（未跑、未判定、超预算、出错都算没解出），区间为 95% Wilson 区间。模拟模型的运行只反映流程，不反映模型能力。', 'Results come from the run files under ~/.mathlab/eval. Solve rates count every problem (not run, undecided, budget-stopped and errors are unsolved); intervals are 95 % Wilson. Mock runs reflect the harness, not model ability.')}</p></header>
        {runs && !runs.length && <Empty icon={<BarChart3 size={20} />} title={L('还没有评测结果', 'No evaluation results yet')}><span className="mono">npm run mathlab:eval -- --config T</span> · <span className="mono">sh packages/mathlab/scripts/arena.sh dev 40 --yes</span></Empty>}
        {evals.length > 0 && (
          <Panel title={L('评测运行', 'Evaluation runs')} sub={L('点选两次运行做逐题配对比较', 'Click two runs for a paired per-problem comparison')} bodyClass="p-0">
            <table className="w-full text-[12px]"><thead className="text-left text-ink-3"><tr><th className="px-3 py-1.5">{L('时间', 'Time')}</th><th>{L('配置', 'Config')}</th><th>{L('题集', 'Suite')}</th><th>{L('严格解题率（95% 区间）', 'Strict solve rate (95 % CI)')}</th><th>{L('解出/总数', 'Solved/total')}</th><th>{L('调用/解出一题', 'Calls / solved')}</th><th>{L('形式化验证率', 'Formal verification')}</th></tr></thead>
              <tbody>{evals.map((r) => (
                <tr key={r.id} onClick={() => pick(r.id)} className={cn('cursor-pointer border-t border-line hover:bg-panel-2', (r.id === a || r.id === b) && 'bg-accent-soft')}>
                  <td className="mono px-3 py-1">{fmtTime(r.createdAt)}</td>
                  <td>{r.config}{r.searchPolicy && r.config === 'C' ? <span className="mono text-[10.5px] text-ink-3"> · {r.searchPolicy}</span> : null} {r.mock && <Badge tone="warn">MOCK</Badge>} {r.heldOut && <Badge tone="accent">{L('留出集', 'held-out')}</Badge>}</td>
                  <td className="mono">{r.suite}</td>
                  <td><RateBar p={r.metrics?.strictSolveRate} /></td>
                  <td className="mono">{r.totals?.passed}/{r.totals?.problems}</td>
                  <td className="mono">{r.metrics?.callsPerVerified ?? '—'}</td>
                  <td className="mono">{r.metrics ? `${r.metrics.formalVerificationRate.k}/${r.metrics.formalVerificationRate.n}` : '—'}</td>
                </tr>
              ))}</tbody></table>
          </Panel>
        )}
        {(a || b) && (
          <Panel title={L('配对比较', 'Paired comparison')} sub={`A = ${a ?? '—'} · B = ${b ?? L('再选一次运行', 'select a second run')}`} bodyClass="p-3">
            {error && <div className="text-[12px] text-bad">{error}</div>}
            {paired && (
              <div className="grid grid-cols-2 gap-4 text-[12px] md:grid-cols-4">
                <KV k={L('配对题目', 'Paired problems')} v={String(paired.comparison.n)} /><KV k={L('两者都解出', 'Both solved')} v={String(paired.comparison.both)} />
                <KV k={L('只有 A 解出', 'Only A')} v={String(paired.comparison.onlyA)} /><KV k={L('只有 B 解出', 'Only B')} v={String(paired.comparison.onlyB)} />
                <KV k={L('解题率差 B−A', 'Difference B − A')} v={`${(100 * paired.comparison.diff).toFixed(1)} pp`} /><KV k={L('95% 配对 bootstrap', '95 % paired bootstrap')} v={`${(100 * paired.comparison.ci95[0]).toFixed(1)} … ${(100 * paired.comparison.ci95[1]).toFixed(1)}`} />
                <KV k="McNemar p" v={String(paired.comparison.mcnemarP)} /><KV k={L('题目一致', 'Same problems')} v={paired.comparison.sameProblems ? '✓' : `✗ (${paired.comparison.missing.length})`} />
              </div>
            )}
          </Panel>
        )}
        {trust.length > 0 && (
          <Panel title={L('验证器可信度', 'Verifier trust suite')} sub={L('带标签的作弊文件必须全部被拒，正常证明必须被接受', 'Labelled attack files must all be rejected; honest proofs must be accepted')} bodyClass="p-0">
            <table className="w-full text-[12px]"><thead className="text-left text-ink-3"><tr><th className="px-3 py-1.5">{L('时间', 'Time')}</th><th>Lean</th><th>{L('误接受率', 'False acceptance')}</th><th>{L('误拒绝率', 'False rejection')}</th><th>{L('未判定', 'Undecided')}</th></tr></thead>
              <tbody>{trust.map((r) => <tr key={r.id} className="border-t border-line"><td className="mono px-3 py-1">{fmtTime(r.createdAt)}</td><td>{r.trust.leanAvailable ? '✓' : L('未安装', 'not installed')}</td><td><RateBar p={r.trust.falseAcceptance} /> <span className="mono text-ink-3">{r.trust.falseAcceptance.k}/{r.trust.falseAcceptance.n}</span></td><td><RateBar p={r.trust.falseRejection} /> <span className="mono text-ink-3">{r.trust.falseRejection.k}/{r.trust.falseRejection.n}</span></td><td>{r.trust.undecided}</td></tr>)}</tbody></table>
          </Panel>
        )}
      </div>
    </div>
  );
}

// ─── Strategy Evolution Lab ─────────────────────────────────────────────────────
const STATUS_TONE: Record<string, 'ok' | 'run' | 'warn' | 'bad' | 'idle'> = { production: 'ok', 'awaiting-approval': 'run', candidate: 'idle', rejected: 'bad', retired: 'idle' };

export function StrategyPage() {
  const { data: reg, reload } = useResource<any>('/strategies', 0);
  const [by, setBy] = useState(''); const [msg, setMsg] = useState<string>(); const [open, setOpen] = useState<string>();
  const versions = useMemo(() => Object.values(reg?.versions ?? {}) as any[], [reg]);
  const act = async (path: string, json: unknown) => { setMsg(undefined); try { await api(path, { json }); reload(); } catch (e) { setMsg((e as Error).message); } };
  if (!reg) return <Empty icon={<FlaskConical size={20} />} title={L('正在读取策略…', 'Loading strategies…')} />;
  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4">
        <header><h1 className="text-[20px] font-semibold tracking-tight">{L('策略实验室', 'Strategy lab')}</h1>
          <p className="mt-0.5 text-[12.5px] text-ink-3">{L('候选策略每次只改一个参数；先在开发集初筛，再在验证集评测，通过所有门槛后由你批准才上线。验证器、审稿规则和预算不能被策略修改；留出测试集不参与。用模拟模型评测的结果永远不能上线。', 'Candidates change one parameter at a time; screened on the dev split, evaluated on the validation split, released only after every gate passes and you approve. The verifier, review policy and budgets cannot be changed by a strategy; the held-out test split is never used. Mock evaluations can never be released.')}</p></header>
        {msg && <div className="text-[12px] text-bad">{msg}</div>}
        <Panel title={L('当前生产策略', 'Production strategy')} bodyClass="flex items-center gap-3 p-3 text-[12.5px]">
          <span className="mono">{reg.production}</span><span className="mono text-ink-3">{JSON.stringify(reg.versions[reg.production]?.params ?? {})}</span>
          <input className={cn(field, 'ml-auto w-[180px]')} placeholder={L('你的名字', 'Your name')} value={by} onChange={(e) => setBy(e.target.value)} />
          <Button size="sm" variant="outline" disabled={!by.trim()} onClick={() => void act('/strategies/rollback', { by })}>{L('回滚到上一版', 'Roll back')}</Button>
        </Panel>
        <Panel title={L('版本', 'Versions')} sub={<span className="mono">mathlab strategy propose · mathlab strategy evaluate &lt;id&gt; --real --max-calls N --yes</span>} bodyClass="p-0">
          {versions.map((v) => (
            <div key={v.id} className="border-t border-line px-3 py-2 first:border-0">
              <div className="flex items-center gap-2 text-[12px]">
                <Badge tone={STATUS_TONE[v.status] ?? 'plain'}>{v.status}</Badge><span className="mono">{v.id}</span><span className="mono text-ink-3">{JSON.stringify(v.params)}</span>
                {v.evaluation?.mock && <Badge tone="warn">MOCK</Badge>}
                {v.approvedBy && <span className="text-[11px] text-ink-3">{L('批准人', 'approved by')} {v.approvedBy}</span>}
                <span className="ml-auto flex gap-1">
                  {v.evaluation && <Button size="sm" variant="ghost" onClick={() => setOpen(open === v.id ? undefined : v.id)}>{L('报告', 'Report')}</Button>}
                  {v.status === 'awaiting-approval' && <Button size="sm" variant="primary" disabled={!by.trim() || v.evaluation?.mock} title={v.evaluation?.mock ? L('模拟评测不能上线', 'Mock evaluations cannot be released') : undefined} onClick={() => void act('/strategies/approve', { id: v.id, by })}>{L('批准上线', 'Approve release')}</Button>}
                </span>
              </div>
              {v.evaluation && <div className="mt-1 flex flex-wrap gap-1">{v.evaluation.gates.map((g: any) => <Badge key={g.gate} tone={g.ok ? 'ok' : 'bad'}>{g.gate}</Badge>)}</div>}
              {open === v.id && <Code className="mt-2 max-h-[320px]">{v.evaluation.report}</Code>}
            </div>
          ))}
        </Panel>
        <Panel title={L('历史', 'History')} bodyClass="p-3">{(reg.history ?? []).slice().reverse().map((h: any, i: number) => <KV key={i} k={`${fmtTime(h.at)} · ${h.action}`} v={`${h.previous ?? '—'} → ${h.production} (${h.by})`} mono />)}</Panel>
      </div>
    </div>
  );
}
