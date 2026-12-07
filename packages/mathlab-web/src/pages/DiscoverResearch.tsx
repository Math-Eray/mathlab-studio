/**
 * Discover new research with Muse. The request goes to the user's own Muse (email bridge or manual handoff); waiting
 * for Muse is shown separately from active research. Candidates are checked independently against the literature
 * (how far others have got), ranked with heuristic weights (not probabilities), and started only on request — or by
 * Auto Select when the user explicitly enabled it.
 */
import { useEffect, useState } from 'react';
import { Copy, Search } from 'lucide-react';
import { api, fmtTime, useResource } from '../api';
import { Badge, Button, Code, Drawer, Empty, PageHeader, ScoreBar, SelectMenu, Tex, Timeline, cn, fieldClass, type Tone } from '../ui';
import { L } from '../progress';
import { go } from '../App';

const DOMAINS: Array<[string, string, string]> = [['', '任意', 'Any'], ['number-theory', '数论', 'Number theory'], ['combinatorics', '组合', 'Combinatorics'], ['graph-theory', '图论', 'Graph theory'], ['algebra', '代数', 'Algebra'], ['analysis', '分析', 'Analysis'], ['geometry', '几何', 'Geometry'], ['probability', '概率', 'Probability'], ['logic', '逻辑与证明复杂度', 'Logic & proof complexity']];
const DIFFICULTIES: Array<[string, string, string, string, string]> = [
  ['single-gap', '1 · 单一缺口', '1 · Single gap', '一个未解决的引理或小界，最多 1 条新引理。', 'One unresolved lemma or small bound, with up to one new lemma.'],
  ['short-proof', '2 · 短证明链', '2 · Short proof', '一个受限情形或参数，最多 2 条新引理。', 'A restricted case or parameter, with up to two new lemmas.'],
  ['several-lemmas', '3 · 多步证明', '3 · Several steps', '最多 4 条相连引理，先做出可独立核验的部分结果。', 'Up to four linked lemmas and an independently checkable first result.'],
  ['technical', '4 · 技术型', '4 · Technical', '最多 6 条新引理，可复用现成工具和范围明确的证书。', 'Up to six new lemmas, with existing tools and bounded certificates.'],
  ['advanced', '5 · 进阶探索', '5 · Advanced', '最多 8 条新引理，要有独立可核验的首个成果。', 'Up to eight new lemmas and a separately checkable first result.'],
];

const REQ: Record<string, [string, string, Tone]> = { DRAFT: ['草稿', 'Draft', 'idle'], WAITING_MUSE: ['在等 Muse 回信', 'Waiting for Muse', 'run'], WAITING_MANUAL: ['等你把提示词交给 Muse', 'Waiting for you to hand it to Muse', 'warn'], RECEIVED: ['已收到', 'Received', 'ok'], IMPORTED: ['已导入候选', 'Candidates imported', 'ok'], INVALID: ['回复格式不对', 'Reply not in the requested format', 'bad'], FAILED: ['没发出去', 'Not sent', 'bad'], TIMEOUT: ['超时没回信', 'No reply (timed out)', 'warn'] };
const LIT: Record<string, [string, string, Tone]> = { CONFIRMED_OPEN: ['有来源确认开放', 'Open per an identified source', 'ok'], APPARENTLY_OPEN: ['有限检索未见解决', 'Apparently open (limited search)', 'run'], PARTIALLY_SOLVED: ['已有部分结果', 'Partially solved', 'warn'], ALREADY_SOLVED: ['已被解决', 'Already solved', 'bad'], UNKNOWN: ['未能检索', 'Unknown', 'idle'] };
const CAND: Record<string, [string, string]> = { PROPOSED: ['待核查', 'To check'], VERIFYING: ['核查中', 'Checking'], VERIFIED: ['已核查', 'Checked'], REJECTED: ['已拒绝', 'Rejected'], STARTED: ['已开始研究', 'Research started'], INVESTIGATE: ['进一步调查', 'Investigating'] };
const PKIND: Record<string, [string, string]> = { solved: ['声称已解决', 'claims a resolution'], partial: ['部分结果', 'partial result'], bound: ['界', 'bound'], computation: ['计算验证', 'computation'] };
const CRIT: Array<[string, string, string]> = [['value', '研究价值', 'Research value'], ['compatibility', '与已有经验的契合', 'Fit with MathLab experience'], ['feasibility', '做出部分结果的可行性', 'Feasibility of partial results'], ['originality', '潜在原创性', 'Potential originality'], ['formal', '形式化可行性', 'Formalization feasibility'], ['compute', '计算资源效率', 'Compute efficiency']];

export function DiscoverResearch({ requestId }: { requestId?: string }) {
  const { data: reqs, reload } = useResource<any[]>('/discovery/requests', 15000);
  const { data: probs } = useResource<any>('/discovery/problems', 0);
  const [cfg, setCfg] = useState({ automatic: false, domain: '', difficulty: 'single-gap', preference: 'balanced', lean: true, originality: 'balanced', count: 6, budgetCalls: 200, autoSelect: false });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string>();
  const send = async () => {
    setBusy(true); setErr(undefined);
    try { const r = await api('/discovery/requests', { json: { ...cfg, domain: cfg.automatic || !cfg.domain ? undefined : cfg.domain } }); reload(); go(`new/muse/${r.id}`); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const seg = (k: keyof typeof cfg, opts: Array<[string, string, string]>) => (
    <div className="grid gap-1 rounded-[10px] border border-line bg-panel-2 p-1" style={{ gridTemplateColumns: `repeat(${opts.length}, minmax(0,1fr))` }}>
      {opts.map(([v, zh, en]) => <button key={v} type="button" onClick={() => setCfg({ ...cfg, [k]: v })} className={cn('h-[30px] rounded-[8px] text-[12.5px]', cfg[k] === v ? 'bg-panel font-medium text-ink shadow-sm' : 'text-ink-3 hover:text-ink-2')}>{L(zh, en)}</button>)}
    </div>
  );
  const selected = requestId ?? reqs?.[0]?.id;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1160px] px-7 py-10">
        <button onClick={() => go('new')} className="text-[12.5px] text-ink-3 hover:text-ink">← {L('新建研究', 'New research')}</button>
        <PageHeader className="mt-3" title={L('让 Muse 发现新问题', 'Discover new research with Muse')}>
          {L('请求只带上你的偏好和 MathLab 数学经验的简短摘要，不带个人记忆、聊天或账号信息。Muse 给出的候选会被独立核查：查文献、看别人做到哪一步、再打分。分数是启发式排序，不是解出来的概率。', 'The request carries only your preferences and a short summary of MathLab’s mathematical experience — no personal memory, chats or credentials. Muse’s candidates are checked independently: literature, how far others got, then a heuristic ranking (not a probability of success).')}
          {probs?.stats?.total ? <span className="mono mt-2 block text-[12px] text-ink-3">{L(`开放问题索引：${probs.stats.byStatus.OPEN ?? 0} 个开放 / ${probs.stats.total} 个（google-deepmind/formal-conjectures）`, `Open-problem index: ${probs.stats.byStatus.OPEN ?? 0} open of ${probs.stats.total} (google-deepmind/formal-conjectures)`)}</span> : null}
        </PageHeader>

        <div className="mt-8 grid gap-8 xl:grid-cols-[340px_minmax(0,1fr)]">
          <section className="flex flex-col gap-4 self-start rounded-[14px] border border-line bg-panel p-5">
            <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 accent-[var(--ink)]" checked={cfg.automatic} onChange={(e) => setCfg({ ...cfg, automatic: e.target.checked })} /><span><span className="block text-[13.5px] font-medium text-ink">{L('自动发现', 'Automatic discovery')}</span><span className="block text-[12.5px] text-ink-2">{L('不用给问题，也不限领域，让 Muse 结合经验自己选。', 'No problem or domain needed; Muse chooses using MathLab’s experience.')}</span></span></label>
            {!cfg.automatic && <div className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{L('领域', 'Domain')}</span><SelectMenu ariaLabel={L('领域', 'Domain')} value={cfg.domain} options={DOMAINS.map(([v, zh, en]) => ({ value: v, label: L(zh, en) }))} onChange={(v) => setCfg({ ...cfg, domain: v })} /></div>}
            <div className="flex flex-col gap-1.5">
              <span className="text-[12.5px] text-ink-2">{L('研究难度', 'Research difficulty')}</span>
              <SelectMenu ariaLabel={L('研究难度', 'Research difficulty')} value={cfg.difficulty}
                options={DIFFICULTIES.map(([value, zh, en]) => ({ value, label: L(zh, en) }))}
                onChange={(difficulty) => setCfg({ ...cfg, difficulty })} />
              {DIFFICULTIES.filter(([key]) => key === cfg.difficulty).map(([key, , , zh, en]) => (
                <p className="text-[12px] leading-relaxed text-ink-3" key={key}>{L(zh, en)}</p>
              ))}
              <p className="text-[12px] leading-relaxed text-ink-2">{L('各档都要有可追溯的文献缺口和可核验的首个成果。', 'Every tier requires a traceable literature gap and a checkable first result.')}</p>
            </div>
            <div className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{L('偏好', 'Preference')}</span>{seg('preference', [['balanced', '均衡', 'Balanced'], ['theory', '理论证明', 'Proofs'], ['computation', '计算数学', 'Computation']])}</div>
            <div className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{L('问题来源', 'Kind of problem')}</span>{seg('originality', [['balanced', '都可以', 'Either'], ['original', '原创猜想', 'Original'], ['extensions', '已有结果的推广', 'Extensions']])}</div>
            <label className="flex items-center gap-2 text-[13px] text-ink"><input type="checkbox" className="accent-[var(--ink)]" checked={cfg.lean} onChange={(e) => setCfg({ ...cfg, lean: e.target.checked })} />{L('优先能用 Lean 形式化的', 'Prefer Lean-formalizable problems')}</label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{L('候选数', 'Candidates')}</span><input type="number" min={1} max={15} className={cn(fieldClass, 'mono')} value={cfg.count} onChange={(e) => setCfg({ ...cfg, count: Number(e.target.value) })} /></label>
              <label className="flex flex-col gap-1.5"><span className="text-[12.5px] text-ink-2">{L('每题预算（调用）', 'Budget (calls)')}</span><input type="number" min={10} max={2000} className={cn(fieldClass, 'mono')} value={cfg.budgetCalls} onChange={(e) => setCfg({ ...cfg, budgetCalls: Number(e.target.value) })} /></label>
            </div>
            <label className="flex items-start gap-3 rounded-[10px] border border-dashed border-line-strong p-3"><input type="checkbox" className="mt-1 accent-[var(--ink)]" checked={cfg.autoSelect} onChange={(e) => setCfg({ ...cfg, autoSelect: e.target.checked })} /><span><span className="block text-[13px] font-medium text-ink">{L('自动选择并开始', 'Auto select and start')}</span><span className="block text-[12px] leading-relaxed text-ink-2">{L('自动开始通过筛选、且有开放问题索引或文献部分结果支持的候选。', 'Starts a screened candidate with support from an open-problem index or reported partial results.')}</span></span></label>
            <Button variant="primary" disabled={busy} onClick={() => void send()}>{L('发给 Muse', 'Send to Muse')}</Button>
            {err && <p className="text-[12.5px] text-bad">{err}</p>}
          </section>

          <section className="min-w-0">
            <h2 className="display text-[26px] text-ink">{L('请求', 'Requests')}</h2>
            {reqs && !reqs.length && <Empty title={L('还没有请求', 'No requests yet')}>{L('在左边设置好偏好后发给 Muse。', 'Set your preferences on the left and send.')}</Empty>}
            <div className="mt-2 rounded-[14px] border border-line bg-panel px-5">
              <Timeline items={(reqs ?? []).slice(0, 8).map((r) => {
                const st = REQ[r.status] ?? REQ.DRAFT!;
                return {
                  when: fmtTime(r.created_at),
                  title: <button className={cn('text-left hover:underline', selected === r.id && 'underline')} onClick={() => go(`new/muse/${r.id}`)}>{r.config.automatic ? L('自动发现', 'Automatic') : (DOMAINS.find((d) => d[0] === (r.config.domain ?? ''))?.[r.config.domain ? 1 : 1] ?? r.config.domain)} · {L(`${r.candidates} 个候选`, `${r.candidates} candidates`)}</button>,
                  body: <span className={cn('inline-flex items-center gap-2', st[2] === 'bad' && 'text-bad', st[2] === 'warn' && 'text-warn')}>{r.status === 'WAITING_MUSE' && <span className="breathe inline-block size-[7px] rounded-full bg-run" />}{L(st[0], st[1])}{r.channel ? <span className="text-ink-3">· {r.channel === 'email' ? L('邮件', 'email') : L('手动', 'manual')}</span> : null}</span>,
                };
              })} />
            </div>
            {selected && <RequestDetail key={selected} id={selected} onChange={reload} />}
          </section>
        </div>
      </div>
    </div>
  );
}

function RequestDetail({ id, onChange }: { id: string; onChange: () => void }) {
  const [busy, setBusy] = useState<string>(); const [msg, setMsg] = useState<{ tone: Tone; text: string }>();
  const { data, reload } = useResource<any>(`/discovery/requests/${id}`, busy === 'verify' ? 1500 : 0);
  const [answer, setAnswer] = useState(''); const [prompt, setPrompt] = useState<string>();
  const [open, setOpen] = useState<string>();
  const [startMode, setStartMode] = useState<'exploratory' | 'strict-formal'>('exploratory');
  const req = data?.request;
  const hasVerifying = ((data?.candidates ?? []) as any[]).some((c) => c.status === 'VERIFYING');
  useEffect(() => { if (!hasVerifying) return; const h = setInterval(reload, 1500); return () => clearInterval(h); }, [hasVerifying, reload]);
  useEffect(() => { if (req?.status !== 'WAITING_MUSE') return; const h = setInterval(() => void api(`/discovery/requests/${id}/poll`, { json: {} }).then(() => { reload(); onChange(); }), 60_000); return () => clearInterval(h); }, [req?.status, id, reload, onChange]);
  const act = async (name: string, fn: () => Promise<unknown>) => { setBusy(name); setMsg(undefined); try { await fn(); reload(); onChange(); } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); } finally { setBusy(undefined); } };
  if (!req) return null;
  const cands = data.candidates as any[];
  const proposed = cands.filter((c) => c.status === 'PROPOSED').length;
  const verifyingList = cands.filter((c) => c.status === 'VERIFYING');
  const checkedCount = cands.filter((c) => !['PROPOSED', 'VERIFYING'].includes(c.status)).length;
  const isChecking = busy === 'verify' || verifyingList.length > 0;
  const checkPct = cands.length ? Math.round((checkedCount / cands.length) * 100) : 0;
  const activeChecking = verifyingList[0] ?? cands.find((c) => c.status === 'PROPOSED');

  return (
    <div className="mt-8">
      {req.status === 'WAITING_MANUAL' && (
        <div className="rounded-[14px] border border-line bg-panel p-5">
          <div className="text-[14px] font-semibold text-ink">{L('Muse 邮件桥没开，需要你转交一次', 'The Muse email bridge is off — hand it over once')}</div>
          <p className="mt-1 text-[13px] text-ink-2">{L('打开 Muse，新建对话，粘贴提示词；把它回复的 JSON 贴到下面。', 'Open Muse, start a new conversation, paste the prompt, then paste its JSON reply below.')}</p>
          <div className="mt-3 flex gap-2"><Button size="sm" variant="outline" onClick={() => void api<string>(`/discovery/requests/${id}/prompt`).then((t) => setPrompt(String(t)))}>{L('看提示词', 'Show prompt')}</Button></div>
          <textarea className={cn(fieldClass, 'mono mt-3 min-h-[120px] text-[12px]')} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={'{"candidates": [...]}'} />
          <Button size="sm" variant="primary" className="mt-2" disabled={!answer.trim() || !!busy} onClick={() => void act('import', () => api(`/discovery/requests/${id}/import`, { json: { answer } }))}>{L('导入 Muse 的回复', 'Import Muse’s reply')}</Button>
        </div>
      )}
      {req.status === 'WAITING_MUSE' && <p className="text-[13.5px] text-ink-2"><span className="breathe mr-2 inline-block size-[7px] rounded-full bg-run" />{L(`已在 ${fmtTime(req.sent_at)} 发给 Muse，正在等回信（这不是在做研究）。每分钟检查一次收件箱。`, `Sent to Muse at ${fmtTime(req.sent_at)}; waiting for the reply (no research is running). The inbox is checked every minute.`)} <button className="text-accent hover:underline" onClick={() => void act('poll', () => api(`/discovery/requests/${id}/poll`, { json: {} }))}>{L('现在检查', 'Check now')}</button></p>}
      {['FAILED', 'TIMEOUT', 'INVALID'].includes(req.status) && <div className="rounded-[12px] border border-bad/30 px-4 py-3 text-[13px] text-bad">{req.error}<div className="mt-2"><Button size="sm" variant="outline" onClick={() => void act('retry', () => api(`/discovery/requests/${id}/retry`, { json: {} }))}>{L('重新发送', 'Send again')}</Button></div></div>}
      {req.status === 'IMPORTED' && req.error && <p className="text-[12.5px] text-ink-3">{L('有些候选没通过格式检查：', 'Some candidates failed validation: ')}{req.error}</p>}
      {msg && <p className={cn('mt-2 text-[12.5px]', msg.tone === 'bad' ? 'text-bad' : 'text-ok')}>{msg.text}</p>}

      {cands.length > 0 && (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <h3 className="display text-[24px] text-ink">{L('候选问题', 'Candidates')}</h3>
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-1 rounded-[10px] border border-line bg-panel-2 p-1 text-[12px]">
                <span className="px-2 text-ink-3">{L('研究模式', 'Mode')}</span>
                {(['exploratory', 'strict-formal'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setStartMode(m)}
                    className={cn('h-[28px] rounded-[7px] px-2.5 transition-colors', startMode === m ? 'bg-panel font-medium text-ink shadow-sm' : 'text-ink-3 hover:text-ink')}
                  >
                    {m === 'exploratory' ? L('探索', 'Exploratory') : L('严格形式化（Lean 4）', 'Strict formal (Lean 4)')}
                  </button>
                ))}
              </div>
              {proposed > 0 && <Button variant="primary" size="sm" disabled={!!busy} onClick={() => void act('verify', async () => { const r = await api(`/discovery/requests/${id}/verify`, { json: {} }); if (r.autoSelect) setMsg({ tone: 'ok', text: r.autoSelect.reason }); })}><Search size={13} />{busy === 'verify' ? L('正在查文献…', 'Checking the literature…') : L(`查文献、看前人进展并排序（${proposed}）`, `Check literature & prior work, rank (${proposed})`)}</Button>}
            </div>
          </div>
          {isChecking && (
            <div className="mt-3 rounded-[12px] border border-line bg-panel px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                <span className="flex items-center gap-2 font-medium text-ink">
                  <span className="breathe inline-block size-[7px] rounded-full bg-run" />
                  {L(`正在核查文献与前人进展：已完成 ${checkedCount} / ${cands.length} 个`, `Checking literature & prior work: ${checkedCount} / ${cands.length} done`)}
                </span>
                <span className="mono text-[11.5px] text-ink-3">{checkPct}%</span>
              </div>
              <div className="mt-2 h-[6px] w-full overflow-hidden rounded-full bg-panel-2">
                <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${Math.max(8, checkPct)}%` }} />
              </div>
              {activeChecking && (
                <p className="mt-1.5 truncate text-[12px] text-ink-3">
                  {L('当前核查：', 'Currently checking: ')}{activeChecking.candidate?.translations?.[L('zh', 'en')]?.title ?? activeChecking.candidate?.title}
                </p>
              )}
            </div>
          )}
          <ol className="mt-3 overflow-hidden rounded-[14px] border border-line bg-panel">
            {cands.map((c, i) => {
              const lit = c.lit_status ? LIT[c.lit_status] : null;
              const display = c.candidate.translations?.[L('zh', 'en')] ?? c.candidate;
              const tier = DIFFICULTIES.find(([key]) => key === data?.request.config.difficulty);
              return (
                <li key={c.id} className={cn('flex gap-5 px-5 py-5 max-[720px]:flex-col', i > 0 && 'border-t border-line', c.status === 'REJECTED' && 'opacity-60')}>
                  <span className="display w-[40px] shrink-0 text-[30px] leading-none text-ink-3">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15.5px] font-semibold leading-snug text-ink"><Tex>{display.title ?? c.candidate.title}</Tex></div>
                    <div className="mt-1 line-clamp-3 text-[13.5px] leading-relaxed text-ink-2"><Tex>{display.statement}</Tex></div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {lit && <Badge tone={lit[2]}>{L(lit[0], lit[1])}</Badge>}
                      <Badge>{L(CAND[c.status]?.[0] ?? c.status, CAND[c.status]?.[1] ?? c.status)}</Badge>
                      <Badge>{tier ? L(tier[1], tier[2]) : L('旧难度 ', 'Legacy difficulty ') + c.candidate.difficulty}</Badge>
                      {c.total != null && (
                        <span
                          className="ml-1 inline-flex items-center gap-2 text-[12px] text-ink-3"
                          title={L('启发式综合推荐分（0–100，按研究价值 25% + 经验契合 25% + 阶段成果可行性 20% + 原创性 15% + 形式化 10% + 效率 5% 加权；不是解出概率，点「看依据与前人进展」看明细）', 'Heuristic priority score (0–100 across 6 weighted criteria; not a solving probability — open Evidence & prior work for breakdown)')}
                        >
                          <span>{L('综合推荐分', 'Score')}</span>
                          <ScoreBar value={Number(c.total)} />
                          <span className="mono font-medium text-ink-2">{Math.round(Number(c.total) * 100)}/100</span>
                        </span>
                      )}
                    </div>
                    {c.reject_reason && <p className="mt-2 text-[12.5px] text-ink-3">{c.reject_reason}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {c.status === 'VERIFIED' && (
                        <Button size="sm" variant="primary" disabled={!!busy} onClick={() => void act(`start_${c.id}`, async () => {
                          const r = await api<any>(`/discovery/candidates/${c.id}/start`, { json: { force: false, mode: startMode } });
                          if (r?.duplicateOf) setOpen(c.id);
                          else if (r?.researchId) go(`r/${r.researchId}`);
                        })}>{busy === `start_${c.id}` ? L('正在创建…', 'Starting…') : c.lit_status === 'PARTIALLY_SOLVED' ? L('基于部分结果继续研究', 'Continue from partial results') : L('开始研究', 'Start research')}</Button>
                      )}
                      {c.status === 'INVESTIGATE' && c.lit_status !== 'ALREADY_SOLVED' && (
                        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void act(`start_${c.id}`, async () => {
                          const r = await api<any>(`/discovery/candidates/${c.id}/start`, { json: { force: true, mode: startMode } });
                          if (r?.duplicateOf) setOpen(c.id);
                          else if (r?.researchId) go(`r/${r.researchId}`);
                        })}>{busy === `start_${c.id}` ? L('正在创建…', 'Starting…') : c.lit_status === 'PARTIALLY_SOLVED' ? L('仍然基于部分结果开始', 'Start from partial results anyway') : L('仍然开始研究', 'Start anyway')}</Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => setOpen(c.id)}>{L('看依据与前人进展', 'Evidence & prior work')}</Button>
                      {c.status === 'STARTED' && c.research_id && <Button size="sm" variant="outline" onClick={() => go(`r/${c.research_id}`)}>{L('打开研究', 'Open study')}</Button>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
      <CandidateDrawer id={open} onClose={() => setOpen(undefined)} onDone={() => { reload(); onChange(); }} weights={data.weights} mode={startMode} onModeChange={setStartMode} />
      <Drawer open={!!prompt} onClose={() => setPrompt(undefined)} title={L('给 Muse 的提示词', 'Prompt for Muse')} width={640}>
        {prompt && <><Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(prompt)}><Copy size={13} />{L('复制', 'Copy')}</Button><Code className="mt-3 border-0 bg-transparent p-0 text-[12px]">{prompt}</Code></>}
      </Drawer>
    </div>
  );
}

function CandidateDrawer({ id, onClose, onDone, weights, mode, onModeChange }: { id?: string; onClose: () => void; onDone: () => void; weights: Record<string, number>; mode: 'exploratory' | 'strict-formal'; onModeChange: (m: 'exploratory' | 'strict-formal') => void }) {
  const { data: c, reload } = useResource<any>(id ? `/discovery/candidates/${id}` : null, 0);
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ tone: Tone; text: string; dup?: any }>();
  const act = async (fn: () => Promise<any>) => { setBusy(true); setMsg(undefined); try { const r = await fn(); onDone(); reload(); return r; } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); } finally { setBusy(false); } };
  const start = async (force = false) => {
    const r = await act(() => api(`/discovery/candidates/${id}/start`, { json: { force, mode } }));
    if (r?.duplicateOf) setMsg({ tone: 'warn', text: r.duplicateOf.kind === 'repository' ? L(`你的仓库里已经有对应项目：${r.duplicateOf.title}。可以去“继续已有研究”接着做。`, `Your repository already has this project: ${r.duplicateOf.title}. Use “Continue existing research”.`) : L(`已有对应的研究：${r.duplicateOf.title}`, `A matching study exists: ${r.duplicateOf.title}`), dup: r.duplicateOf });
    else if (r?.researchId) go(`r/${r.researchId}`);
  };
  const k = c?.candidate; const pw = c?.prior;
  return (
    <Drawer open={!!id} onClose={onClose} title={k ? <Tex>{k.title}</Tex> : '…'} width={560}>
      {k && (
        <div className="flex flex-col gap-5 text-[13.5px]">
          <div className="space-y-3 [overflow-wrap:anywhere]">
            {k.translations?.zh && <div><span className="text-[12px] text-ink-3">中文</span><p className="text-ink"><Tex>{k.translations.zh.statement}</Tex></p></div>}
            <div>{k.translations?.zh && <span className="text-[12px] text-ink-3">English</span>}<p className="text-ink"><Tex>{k.translations?.en?.statement ?? k.statement}</Tex></p></div>
          </div>
          {k.researchGap && k.boundedRoute && <section className="rounded-[10px] border border-line bg-panel-2 p-3 [overflow-wrap:anywhere]">
            <h4 className="font-semibold text-ink">{L('开放缺口和第一步', 'Open gap and first step')}</h4>
            <dl className="mt-2 space-y-2">
              {[
                [L('文献已做到', 'Known boundary'), `${k.researchGap.knownBoundary} (${k.researchGap.locator})`],
                [L('待证命题', 'Missing result'), k.researchGap.missingResult],
                [L('为什么不能直接推出', 'Why this does not follow directly'), k.researchGap.whyNotImplied],
                [L('首个结果', 'First result'), k.boundedRoute.firstResult],
                [L('尝试路线', 'Proof attempt'), k.boundedRoute.proofSketch],
                [L('验收条件', 'Acceptance criterion'), k.boundedRoute.acceptanceCheck],
              ].map(([label, content]) => <div key={label}><dt className="text-[12px] font-medium text-ink-3">{label}</dt><dd className="text-ink-2"><Tex>{content}</Tex></dd></div>)}
            </dl>
            <p className="mt-2 text-[12px] text-ink-3">{L(`Muse 估计首步需 ${k.researchGap.initialCalls} 次调用、工具运行 ${k.researchGap.toolMinutes} 分钟。`, `Muse estimates ${k.researchGap.initialCalls} calls and ${k.researchGap.toolMinutes} tool minutes for the first result.`)}</p>
          </section>}
          <div className="text-[12.5px] text-ink-2">{L('来源：', 'Source: ')}{k.source.title}{k.source.doi ? ` · doi:${k.source.doi}` : ''}{k.source.arxiv ? ` · arXiv:${k.source.arxiv}` : ''}</div>
          {pw && (
            <section>
              <h4 className="text-[13px] font-semibold text-ink">{L('别人做到哪一步了', 'How far others have got')}</h4>
              <p className="mt-1 text-ink-2">{(LIT[pw.status] ? L(LIT[pw.status]![0], LIT[pw.status]![1]) : pw.status)} — {pw.statusReason}</p>
              {pw.progress.length > 0 && <div className="mt-2"><Timeline items={pw.progress.slice(0, 10).map((p: any) => ({ when: p.year ?? '—', title: <span className="text-[12px] font-normal text-ink-3">{L(PKIND[p.kind]?.[0] ?? p.kind, PKIND[p.kind]?.[1] ?? p.kind)} · {p.source}</span>, body: <Tex>{p.text.replace(/\\\(|\\\)/g, '$')}</Tex> }))} /></div>}
              {pw.methods.length > 0 && <p className="mt-2 text-[12.5px] text-ink-2">{L('用过的方法：', 'Methods used: ')}{pw.methods.join(', ')}</p>}
              {pw.obstacles.length > 0 && <div className="mt-2 text-[12.5px] text-ink-2">{L('报告过的障碍：', 'Reported obstacles:')}<ul className="mt-1 list-disc pl-5">{pw.obstacles.slice(0, 5).map((o: string, i: number) => <li key={i}>{o}</li>)}</ul></div>}
              {pw.experience.length > 0 && <p className="mt-2 text-[12.5px] text-ink-2">{L('MathLab 里相关的经验：', 'Related MathLab experience: ')}<span className="mono text-[11.5px]">{pw.experience.map((e: any) => e.id).join(', ')}</span></p>}
              <p className="mt-2 text-[12px] text-ink-3">{L('开始研究时，这些进展会作为带来源的“线索”导入经验库和研究上下文；在 MathLab 重新验证前不算可信结论。', 'When research starts, this progress is imported as sourced leads into the experience library and the study’s context; none of it is trusted until re-verified.')}</p>
              {pw.sourceChecks?.length > 0 && <p className="mono mt-1 text-[11px] text-ink-3">{pw.sourceChecks.join(' · ')}</p>}
            </section>
          )}
          {c.scores && (
            <section>
              <h4 className="text-[13px] font-semibold text-ink">{L('评分（启发式，不是概率）', 'Scores (heuristic, not probabilities)')}</h4>
              <div className="mt-2 flex flex-col gap-2.5">
                {CRIT.map(([key, zh, en]) => c.scores[key] && (
                  <div key={key}>
                    <div className="flex items-center gap-3"><span className="min-w-0 flex-1 text-[12.5px] text-ink">{L(zh, en)} <span className="text-ink-3">· {Math.round((weights?.[key] ?? 0) * 100)}%</span></span><ScoreBar value={c.scores[key].score} /><span className="mono w-[34px] text-right text-[11.5px] text-ink-3">{c.scores[key].score.toFixed(2)}</span></div>
                    <div className="mt-0.5 text-[12px] text-ink-3">{c.scores[key].why}</div>
                  </div>
                ))}
              </div>
            </section>
          )}
          <section className="text-[12.5px] text-ink-2">
            <h4 className="text-[13px] font-semibold text-ink">{L('Muse 的说明（未核实）', 'Muse’s notes (unverified)')}</h4>
            {[[L('已知结果', 'Known results'), k.knownResults], [L('前人尝试', 'Prior attempts'), k.priorAttempts], [L('建议方法', 'Techniques'), k.techniques], [L('起步引理', 'Initial lemmas'), k.initialLemmas], [L('障碍', 'Obstacles'), k.obstacles], [L('不确定之处', 'Uncertainties'), k.uncertainties]].map(([label, xs]) => (xs as string[]).length ? <div key={label as string} className="mt-2"><span className="text-ink-3">{label}：</span>{(xs as string[]).map((x, i) => <div key={i} className="ml-3"><Tex>{x}</Tex></div>)}</div> : null)}
            <div className="mt-2"><span className="text-ink-3">{L('可能的贡献：', 'Potential contribution: ')}</span><Tex>{k.potentialContribution}</Tex></div>
          </section>
          {msg && <div className={cn('text-[12.5px]', msg.tone === 'bad' ? 'text-bad' : 'text-warn')}>{msg.text}{msg.dup && <div className="mt-2 flex gap-2">{msg.dup.kind === 'study' ? <Button size="sm" variant="outline" onClick={() => go(`r/${msg.dup.id}`)}>{L('打开已有研究', 'Open it')}</Button> : <Button size="sm" variant="outline" onClick={() => go('new/github')}>{L('去继续已有研究', 'Continue existing research')}</Button>}<Button size="sm" variant="ghost" onClick={() => void start(true)}>{L('仍然新建', 'Start anyway')}</Button></div>}</div>}
          {c.status !== 'STARTED' && c.status !== 'REJECTED' && (
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <div className="inline-flex w-fit items-center gap-1 rounded-[10px] border border-line bg-panel-2 p-1 text-[12px]">
                <span className="px-2 text-ink-3">{L('研究模式', 'Mode')}</span>
                {(['exploratory', 'strict-formal'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onModeChange(m)}
                    className={cn('h-[28px] rounded-[7px] px-2.5 transition-colors', mode === m ? 'bg-panel font-medium text-ink shadow-sm' : 'text-ink-3 hover:text-ink')}
                  >
                    {m === 'exploratory' ? L('探索', 'Exploratory') : L('严格形式化（Lean 4）', 'Strict formal (Lean 4)')}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" disabled={busy || (c.status !== 'VERIFIED' && c.status !== 'INVESTIGATE') || c.lit_status === 'ALREADY_SOLVED'} onClick={() => void start(c.status === 'INVESTIGATE')}>{c.lit_status === 'PARTIALLY_SOLVED' ? L('基于部分结果继续研究', 'Continue from partial results') : c.status === 'INVESTIGATE' ? L('仍然开始研究', 'Start anyway') : L('开始研究', 'Start research')}</Button>
                <Button variant="outline" disabled={busy} onClick={() => void act(() => api(`/discovery/candidates/${id}/investigate`, { json: { note: 'requested by user' } }))}>{L('再查一遍', 'Investigate further')}</Button>
              </div>
              {c.status === 'PROPOSED' && <p className="text-[12px] text-ink-3">{L('先查文献再开始。', 'Check the literature first.')}</p>}
              <div className="flex gap-2"><input className={cn(fieldClass, 'h-[34px] py-1 text-[12.5px]')} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={L('拒绝原因（会记住，下次不再推荐）', 'Reason (remembered; not proposed again)')} /><Button size="sm" variant="danger" disabled={reason.trim().length < 3 || busy} onClick={() => void act(() => api(`/discovery/candidates/${id}/reject`, { json: { reason } }))}>{L('拒绝', 'Reject')}</Button></div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
