/**
 * Experience Library (persistent mathematical experience across studies) and GitHub Research Sync.
 * Both read the engine's records only; GitHub authentication stays with `gh`/`git` (no tokens in the UI).
 */
import { useState } from 'react';
import { BookMarked, GitBranch, GitPullRequest } from 'lucide-react';
import { api, useResource, fmtTime } from '../api';
import { Badge, Button, Code, Empty, KV, Panel, Stat, Tex, cn } from '../ui';
import { L } from '../progress';

const field = 'rounded-[7px] border border-line bg-panel-2 px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent';
const TRUSTED = new Set(['FORMALLY_VERIFIED', 'EXACT_COMPUTATION', 'SOURCE_BACKED']);
const STATUS_LABEL: Record<string, string> = { FORMALLY_VERIFIED: 'Lean-verified', EXACT_COMPUTATION: 'Exact computation', RIGOROUS_PROOF_REVIEWED: 'Rigorous proof, reviewed', SOURCE_BACKED: 'Source-backed', CONDITIONAL: 'Conditional', HEURISTIC: 'Heuristic', UNVERIFIED: 'Unverified', REFUTED: 'Refuted' };
const STATUS_ZH: Record<string, string> = { FORMALLY_VERIFIED: 'Lean 已验证', EXACT_COMPUTATION: '精确计算', RIGOROUS_PROOF_REVIEWED: '严格证明·已审', SOURCE_BACKED: '文献支持', CONDITIONAL: '有条件成立', HEURISTIC: '经验/启发式', UNVERIFIED: '未验证', REFUTED: '已推翻' };
const CAT_LABEL: Record<string, string> = { theorem: 'Theorem', lemma: 'Lemma', 'proven-method': 'Proven method', 'failed-method': 'Failed method', counterexample: 'Counterexample', 'computation-technique': 'Computation technique', 'search-algorithm': 'Search algorithm', 'search-reduction': 'Search pruning', reduction: 'Reduction', 'dead-end': 'Dead end', 'lean-experience': 'Lean experience', 'review-error': 'Review error', 'known-literature': 'Known literature', 'open-problem': 'Open problem', transferable: 'Transferable insight' };
const CAT_ZH: Record<string, string> = { theorem: '定理', lemma: '引理', 'proven-method': '有效方法', 'failed-method': '失败方法', counterexample: '反例', 'computation-technique': '计算技巧', 'search-algorithm': '搜索算法', 'search-reduction': '搜索剪枝', reduction: '约化', 'dead-end': '死胡同', 'lean-experience': 'Lean 经验', 'review-error': '审稿常见错误', 'known-literature': '已知文献', 'open-problem': '开放问题', transferable: '可迁移经验' };
const DOMAINS: Array<[string, string, string]> = [['number-theory', '数论', 'Number theory'], ['combinatorics', '组合', 'Combinatorics'], ['analysis', '分析', 'Analysis'], ['algebra', '代数', 'Algebra'], ['geometry', '几何', 'Geometry'], ['probability', '概率', 'Probability'], ['general', '通用', 'General']];
const statusTone = (s: string) => (TRUSTED.has(s) ? 'ok' : s === 'REFUTED' ? 'bad' : s === 'RIGOROUS_PROOF_REVIEWED' || s === 'CONDITIONAL' ? 'run' : 'warn') as 'ok' | 'bad' | 'run' | 'warn';
const statusText = (s: string) => L(STATUS_ZH[s] ?? s, STATUS_LABEL[s] ?? s);

// ─── Experience Library ─────────────────────────────────────────────────────────
export function ExperiencePage() {
  const [q, setQ] = useState(''); const [cat, setCat] = useState(''); const [dom, setDom] = useState(''); const [st, setSt] = useState(''); const [proj, setProj] = useState(''); const [revoked, setRevoked] = useState(false);
  const qs = new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(cat ? { category: cat } : {}), ...(dom ? { domain: dom } : {}), ...(st ? { status: st } : {}), ...(proj ? { project: proj } : {}), ...(revoked ? { revoked: '1' } : {}) }).toString();
  const { data, reload } = useResource<{ entries: any[]; stats: any }>(`/experiences?${qs}`, 0);
  const { data: meta } = useResource<{ categories: string[]; statuses: string[]; memoryDir: string; projects: Array<{ id: string; title: string | null }> }>('/experiences/meta', 0);
  const [open, setOpen] = useState<string>(); const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string }>(); const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<string>) => { setBusy(true); setMsg(undefined); try { setMsg({ tone: 'ok', text: await fn() }); reload(); } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); } finally { setBusy(false); } };
  const distill = () => act(async () => { const r = await api<any[]>('/experiences/distill', { json: {} }); const n = r.reduce((a, x) => a + x.created.length + x.versioned.length, 0); return L(`已从 ${r.length} 个研究提炼，新增或更新 ${n} 条`, `Distilled ${r.length} studies; ${n} entries created or updated`); });
  const exportMd = () => act(async () => { const r = await api('/experiences/export-markdown', { json: {} }); return L(`已写入 ${r.entries} 条到 ${r.dir}`, `Wrote ${r.entries} entries to ${r.dir}`); });
  const exportZip = () => act(async () => { const r = await api<{ zip: string; entries: number }>('/experiences/export-bundle', { json: {} }); const f = r.zip.split('/').pop()!; const a = document.createElement('a'); a.href = `/api/v1/experiences/bundle/download?file=${encodeURIComponent(f)}`; a.download = f; a.click(); return L(`已导出 ${r.entries} 条：${r.zip}`, `Exported ${r.entries} entries: ${r.zip}`); });
  const importZip = (file: File) => act(async () => {
    const buf = new Uint8Array(await file.arrayBuffer()); let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const r = await api('/experiences/import-bundle', { json: { base64: btoa(bin) } }).catch((e) => { throw e; });
    const x = r.experiences ?? {};
    return L(`导入完成：新增 ${x.imported?.length ?? 0}，重复 ${x.unchanged ?? 0}，冲突 ${x.conflicts?.length ?? 0}，恢复研究 ${r.researchRestored.length}（已暂停，证据需在本机重新验证）`, `Imported ${x.imported?.length ?? 0}, unchanged ${x.unchanged ?? 0}, conflicts ${x.conflicts?.length ?? 0}; restored ${r.researchRestored.length} studies (paused; evidence must be re-verified here)`);
  });
  const s = data?.stats;
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-6 pb-3 pt-5">
        <div className="flex flex-wrap items-center gap-2"><h1 className="mr-2 text-[20px] font-semibold tracking-tight">{L('数学经验库', 'Experience library')}</h1>
          <input aria-label={L('搜索', 'Search')} className={cn(field, 'ml-auto w-[280px]')} placeholder={L('搜索命题、方法、标签…', 'Search statements, methods, tags…')} value={q} onChange={(e) => setQ(e.target.value)} />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void distill()}>{L('立即提炼', 'Distill now')}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void exportMd()}>{L('写出 Markdown', 'Write Markdown')}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void exportZip()}>{L('导出 zip', 'Export zip')}</Button>
          <label className={cn('inline-flex h-7 cursor-pointer items-center rounded-[7px] border border-line px-2.5 text-[12px] hover:bg-panel-2', busy && 'pointer-events-none opacity-50')}>{L('导入 zip', 'Import zip')}<input type="file" accept=".zip" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importZip(f); e.target.value = ''; }} /></label>
        </div>
        <p className="mt-1 text-[12px] text-ink-3">{L('每次研究结束或有新证据时自动提炼。只有 Lean 验证、精确计算、文献支持的条目算“可信”；其余只作线索，模型看到时也会标明。导入的条目一律先当作未验证。', 'Distilled automatically when studies change state. Only Lean-verified, exactly computed or source-backed entries are trusted; everything else is a lead and is labelled as such for the models. Imported entries always start unverified.')} {meta && <span className="mono">{meta.memoryDir}</span>}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <select aria-label={L('类别', 'Category')} className={field} value={cat} onChange={(e) => setCat(e.target.value)}><option value="">{L('全部类别', 'All categories')}</option>{meta?.categories.map((c) => <option key={c} value={c}>{L(CAT_ZH[c] ?? c, CAT_LABEL[c] ?? c)}</option>)}</select>
          <select aria-label={L('领域', 'Domain')} className={field} value={dom} onChange={(e) => setDom(e.target.value)}><option value="">{L('全部领域', 'All domains')}</option>{DOMAINS.map(([k, zh, en]) => <option key={k} value={k}>{L(zh, en)}</option>)}</select>
          <select aria-label={L('验证状态', 'Status')} className={field} value={st} onChange={(e) => setSt(e.target.value)}><option value="">{L('全部状态', 'All statuses')}</option>{meta?.statuses.map((x) => <option key={x} value={x}>{statusText(x)}</option>)}</select>
          <select aria-label={L('来源项目', 'Project')} className={field} value={proj} onChange={(e) => setProj(e.target.value)}><option value="">{L('全部项目', 'All projects')}</option>{meta?.projects.map((p) => <option key={p.id} value={p.id}>{(p.title ?? p.id).slice(0, 50)}</option>)}</select>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-ink-2"><input type="checkbox" checked={revoked} onChange={(e) => setRevoked(e.target.checked)} />{L('显示已撤销', 'Show revoked')}</label>
        </div>
      </header>
      {msg && <div className={cn('px-6 py-1.5 text-[12px]', msg.tone === 'bad' ? 'text-bad' : 'text-ok')}>{msg.text}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
        {s && <div className="mb-3 grid grid-cols-4 gap-2"><Stat label={L('条目总数', 'Entries')} value={s.total} /><Stat label={L('可信', 'Trusted')} value={s.trusted} tone="ok" /><Stat label={L('线索', 'Leads')} value={s.leads} tone="warn" /><Stat label={L('已撤销', 'Revoked')} value={s.revoked} tone="bad" /></div>}
        {data && !data.entries.length && <Empty icon={<BookMarked size={20} />} title={L('还没有经验条目', 'No experience yet')}>{L('研究推进后会自动提炼；也可以点“立即提炼”。', 'Entries appear as studies progress, or click “Distill now”.')}</Empty>}
        {(data?.entries ?? []).map((e) => <ExperienceRow key={e.id} e={e} open={open === e.id} onToggle={() => setOpen(open === e.id ? undefined : e.id)} onChanged={reload} />)}
      </div>
    </div>
  );
}

function ExperienceRow({ e, open, onToggle, onChanged }: { e: any; open: boolean; onToggle: () => void; onChanged: () => void }) {
  const { data: d } = useResource<{ versions: any[]; uses: any[]; links: any[] }>(open ? `/experiences/${e.id}` : null, 0);
  const [reason, setReason] = useState(''); const [err, setErr] = useState<string>();
  const revoke = async () => { setErr(undefined); try { await api(`/experiences/${e.id}/revoke`, { json: { reason } }); setReason(''); onChanged(); } catch (x) { setErr((x as Error).message); } };
  return (
    <div className={cn('mb-2 rounded-[9px] border border-line bg-panel', e.revokedAt && 'opacity-60')}>
      <button className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left text-[11.5px]" onClick={onToggle}>
        <Badge tone={statusTone(e.verification)}>{statusText(e.verification)}</Badge>
        <span className="mono text-ink-3">{e.id} · v{e.version}</span>
        <span className="text-[13px] font-medium text-ink">{e.title}</span>
        <Badge tone="plain">{L(CAT_ZH[e.category] ?? e.category, CAT_LABEL[e.category] ?? e.category)}</Badge>
        {e.needsReview && <Badge tone="warn">{L('依赖被撤销，需复查', 'needs review')}</Badge>}
        {e.origin === 'imported' && <Badge tone="idle">{L('导入', 'imported')}{e.claimedVerification ? ` · ${L('原标', 'claimed')} ${e.claimedVerification}` : ''}</Badge>}
        <span className="ml-auto text-ink-3">{(e.sourceTitle ?? e.sourceResearch ?? '').slice(0, 40)}</span>
      </button>
      <div className="px-3 pb-2 text-[13px]"><Tex>{String(e.statement).slice(0, open ? 4000 : 280)}</Tex></div>
      {open && (
        <div className="border-t border-line px-3 py-2 text-[12px]">
          <div className="grid grid-cols-2 gap-x-6">
            <KV k={L('领域', 'Domain')} v={e.domain} /><KV k={L('标签', 'Tags')} v={(e.tags ?? []).join(', ') || '—'} />
            <KV k={L('创建', 'Created')} v={fmtTime(e.createdAt)} /><KV k={L('最近验证', 'Last verified')} v={fmtTime(e.lastVerifiedAt)} />
            <KV k={L('Lean 定理', 'Lean theorem')} v={e.leanTheorem ?? '—'} mono /><KV k={L('取代', 'Supersedes')} v={e.supersedes ?? '—'} mono />
          </div>
          {e.conditions && <p className="mt-2"><b>{L('适用条件', 'Applicable conditions')}：</b><Tex>{e.conditions}</Tex></p>}
          {e.method && <p className="mt-1"><b>{L('方法', 'Method')}：</b><Tex>{e.method}</Tex></p>}
          {e.justification && <p className="mt-1"><b>{L('依据', 'Justification')}：</b><Tex>{e.justification}</Tex></p>}
          {e.limitations && <p className="mt-1"><b>{L('已知局限', 'Known limitations')}：</b><Tex>{e.limitations}</Tex></p>}
          {e.revokedAt && <p className="mt-1 text-bad">{L('已撤销', 'Revoked')} {fmtTime(e.revokedAt)}：{e.revokeReason}</p>}
          <Code className="mt-2 max-h-[160px] overflow-auto">{JSON.stringify(e.evidence, null, 2)}</Code>
          {d && <div className="mt-2 grid grid-cols-2 gap-4">
            <div><div className="font-medium">{L('版本历史', 'Versions')}</div>{d.versions.length ? d.versions.map((v) => <div key={v.version} className="mono text-[11px] text-ink-3">v{v.version} · {v.verification} · {fmtTime(v.lastVerifiedAt ?? v.createdAt)}</div>) : <div className="text-ink-3">—</div>}</div>
            <div><div className="font-medium">{L('被哪些研究用过', 'Used by')}</div>{d.uses.length ? d.uses.slice(0, 8).map((u, i) => <div key={i} className="mono text-[11px] text-ink-3">{u.research_id} · {u.purpose} · {fmtTime(u.used_at)}</div>) : <div className="text-ink-3">—</div>}</div>
          </div>}
          {!e.revokedAt && <div className="mt-2 flex gap-2"><input className={cn(field, 'flex-1')} placeholder={L('撤销原因（必填；会通知依赖它的条目并让研究图重新判断）', 'Reason (required; dependants are flagged and the research graph re-evaluated)')} value={reason} onChange={(x) => setReason(x.target.value)} /><Button size="sm" variant="danger" disabled={reason.trim().length < 3} onClick={() => void revoke()}>{L('撤销', 'Revoke')}</Button></div>}
          {err && <div className="mt-1 text-bad">{err}</div>}
        </div>
      )}
    </div>
  );
}

// ─── GitHub Research Sync ───────────────────────────────────────────────────────
const MODES: Array<[string, string, string, string, string]> = [
  ['local-only', '只存本地', 'Local only', '不连 GitHub，成果只留在本机。', 'Nothing goes to GitHub.'],
  ['review-before-push', '推送前审核（推荐）', 'Review before push (recommended)', '自动在本地提交，你看过差异后点“批准推送”。', 'Commits locally; you approve each push after reviewing the diff.'],
  ['auto-milestone', '里程碑自动同步', 'Auto milestone sync', '经过验证的里程碑自动推送到研究分支。', 'Verified milestones are pushed to the research branch automatically.'],
  ['auto-pr', '自动开 PR', 'Auto PR', '推送后自动创建或更新 Pull Request（不会自动合并）。', 'Also opens or updates a pull request (never merges).'],
];
const MILESTONE_LABEL: Record<string, string> = { lemma: 'Lemma', theorem: 'Theorem', subproblem: 'Subproblem', 'case-classification': 'Case classification', computation: 'Computation', bound: 'Bound', counterexample: 'Counterexample', formal: 'Lean formalization', algorithm: 'Algorithm', 'paper-draft': 'Paper draft', 'paper-final': 'Final paper', 'research-summary': 'Research summary', memory: 'Experience library' };
const MILESTONE_ZH: Record<string, string> = { lemma: '引理', theorem: '定理', subproblem: '子问题', 'case-classification': '分类讨论', computation: '计算结果', bound: '界', counterexample: '反例', formal: 'Lean 形式化', algorithm: '算法', 'paper-draft': '论文草稿', 'paper-final': '论文终稿', 'research-summary': '研究总结', memory: '经验库' };
const JOB_TONE: Record<string, 'ok' | 'run' | 'warn' | 'bad' | 'idle'> = { PUSHED: 'ok', PR_OPENED: 'ok', AWAITING_APPROVAL: 'run', PENDING: 'run', LOCAL_ONLY: 'idle', SKIPPED: 'idle', DUPLICATE: 'idle', FAILED: 'bad', BLOCKED: 'bad', CONFLICT: 'warn' };
const JOB_LABEL: Record<string, string> = { PUSHED: 'Pushed', PR_OPENED: 'PR opened', AWAITING_APPROVAL: 'Awaiting your approval', PENDING: 'Queued', LOCAL_ONLY: 'Local only', SKIPPED: 'Skipped', DUPLICATE: 'No change', FAILED: 'Failed (can retry)', BLOCKED: 'Blocked by a check', CONFLICT: 'Remote conflict' };
const JOB_ZH: Record<string, string> = { PUSHED: '已推送', PR_OPENED: '已开 PR', AWAITING_APPROVAL: '等你批准推送', PENDING: '排队中', LOCAL_ONLY: '仅本地', SKIPPED: '已跳过', DUPLICATE: '重复/无变化', FAILED: '失败（可重试）', BLOCKED: '被检查拦下', CONFLICT: '远程冲突' };

export function GitHubSyncPage() {
  const { data: st, reload } = useResource<any>('/github-sync/status', 0);
  const { data: jobs, reload: reloadJobs } = useResource<any[]>('/github-sync/jobs', 8000);
  const { data: commits } = useResource<any[]>(st?.config?.bound ? '/github-sync/commits' : null, 0);
  const { data: prs } = useResource<any[]>(st?.config?.bound && st?.auth?.ok ? '/github-sync/prs' : null, 0);
  const { data: studies } = useResource<any[]>('/research', 0);
  const [repo, setRepo] = useState(''); const [confirm, setConfirm] = useState(false); const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string }>(); const [busy, setBusy] = useState(false);
  const [diff, setDiff] = useState<{ id: string; text: string }>(); const [manual, setManual] = useState({ researchId: '', milestone: 'research-summary' });
  const c = st?.config;
  const act = async (fn: () => Promise<string>) => { setBusy(true); setMsg(undefined); try { setMsg({ tone: 'ok', text: await fn() }); } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); } finally { setBusy(false); reload(); reloadJobs(); } };
  const save = (patch: Record<string, unknown>) => act(async () => { await api('/github-sync/config', { method: 'PUT', json: patch }); return L('已保存', 'Saved'); });
  const jobAct = (id: string, what: 'approve' | 'retry' | 'discard') => act(async () => { const j = await api(`/github-sync/jobs/${id}/${what}`, { json: {} }); return `${L(JOB_ZH[j.status] ?? j.status, JOB_LABEL[j.status] ?? j.status)}${j.error ? ` — ${j.error}` : ''}`; });
  const showDiff = async (id: string) => { if (diff?.id === id) return setDiff(undefined); const j = await api(`/github-sync/jobs/${id}`); setDiff({ id, text: j.diff ?? '' }); };
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-6 pb-3 pt-5">
        <div className="mx-auto max-w-[1080px]">
        <h1 className="text-[20px] font-semibold tracking-tight">{L('GitHub 科研同步', 'GitHub research sync')}</h1>
        <p className="mt-1 text-[12px] text-ink-3">{L('把经过验证的研究里程碑整理进你的科研仓库（例如 Math-Eray/001）。只写研究分支，从不 force push，不改 main，不动仓库里的其他文件；认证完全交给 gh / git，本软件不读取任何 Token。', 'Archives verified research milestones into your research repository (e.g. Math-Eray/001). Writes only the research branch, never force-pushes or touches main or unrelated files; authentication stays with gh / git and no token is read.')}</p>
        </div>
      </header>
      {msg && <div className={cn('px-6 py-1.5 text-[12px]', msg.tone === 'bad' ? 'text-bad' : 'text-ok')}>{msg.text}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className="mx-auto flex max-w-[1080px] flex-col gap-4">
        <Panel bodyClass="p-4" title={L('仓库绑定', 'Repository')} sub={c?.bound ? L(`已绑定 ${c.repo}`, `Bound to ${c.repo}`) : L('尚未绑定——绑定前不会写入任何仓库', 'Not bound — nothing is written until you bind one')}>
          <div className="grid gap-x-10 text-[12px] md:grid-cols-2">
            <KV k={L('GitHub 登录', 'GitHub sign-in')} v={st ? <Badge tone={st.auth?.ok ? 'ok' : 'bad'}>{st.auth?.detail}</Badge> : '…'} />
            <KV k={L('写权限', 'Write access')} v={st ? <Badge tone={st.access?.push ? 'ok' : 'warn'}>{st.access?.detail}</Badge> : '…'} />
            <KV k={L('本地克隆', 'Local clone')} v={c?.localClonePath} mono /><KV k={L('可见性', 'Visibility')} v={c?.visibility ?? st?.access?.visibility ?? '—'} />
          </div>
          {!st?.auth?.ok && <p className="mt-2 text-[12px] text-ink-2">{L('先在终端运行 ', 'Run ')}<code className="mono">gh auth login</code>{L(' 登录 GitHub，然后刷新本页。', ' in a terminal, then refresh this page.')}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3">
            <input aria-label={L('仓库', 'Repository')} className={cn(field, 'w-[240px]')} placeholder={c?.repo ?? 'Math-Eray/001'} value={repo} onChange={(e) => setRepo(e.target.value)} />
            <label className="inline-flex items-center gap-1.5 text-[12px]"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />{L('我确认 MathLab 可以向这个仓库的研究分支写入', 'I confirm MathLab may write to this repository’s research branch')}</label>
            <Button size="sm" variant="primary" disabled={!confirm || busy} onClick={() => void act(async () => { const r = await api('/github-sync/bind', { json: { repo: (repo.trim() || c?.repo || 'Math-Eray/001'), confirm: true } }); return r.detail; })}>{L('绑定', 'Bind')}</Button>
            {c?.bound && <Button size="sm" variant="ghost" onClick={() => void act(async () => { await api('/github-sync/unbind', { json: {} }); return L('已解除绑定', 'Unbound'); })}>{L('解除绑定', 'Unbind')}</Button>}
          </div>
        </Panel>

        {c && <Panel bodyClass="p-4" title={L('同步方式', 'Sync policy')}>
          <div className="grid gap-2 md:grid-cols-2">
            {MODES.map(([id, zh, en, dzh, den]) => (
              <button key={id} onClick={() => void save({ mode: id })} className={cn('rounded-[9px] border px-3 py-2 text-left text-[12px]', c.mode === id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-panel-2')}>
                <div className="font-medium">{L(zh, en)}</div><div className="text-ink-3">{L(dzh, den)}</div>
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[12px]">
            <label className="inline-flex items-center gap-1.5">{L('研究分支', 'Research branch')} <input className={cn(field, 'w-[180px]')} defaultValue={c.researchBranch} onBlur={(e) => e.target.value !== c.researchBranch && void save({ researchBranch: e.target.value.trim() })} /></label>
            <label className="inline-flex items-center gap-1.5">{L('默认分支', 'Default branch')} <input className={cn(field, 'w-[110px]')} defaultValue={c.defaultBranch} onBlur={(e) => e.target.value !== c.defaultBranch && void save({ defaultBranch: e.target.value.trim() })} /></label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={c.prPolicy === 'on-milestone'} onChange={(e) => void save({ prPolicy: e.target.checked ? 'on-milestone' : 'none' })} />{L('推送后维护一个 PR', 'Keep a PR open after pushing')}</label>
            <Button size="sm" variant={c.paused ? 'primary' : 'outline'} onClick={() => void save({ paused: !c.paused })}>{c.paused ? L('恢复同步', 'Resume sync') : L('暂停同步', 'Pause sync')}</Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-line pt-3 text-[12px]">
            <span className="w-full text-ink-3">{L('允许同步的成果：', 'Allowed milestones:')}</span>
            {Object.keys(MILESTONE_ZH).map((m) => <label key={m} className="inline-flex items-center gap-1"><input type="checkbox" checked={c.allowedCategories.includes(m)} onChange={(e) => void save({ allowedCategories: e.target.checked ? [...c.allowedCategories, m] : c.allowedCategories.filter((x: string) => x !== m) })} />{L(MILESTONE_ZH[m]!, MILESTONE_LABEL[m]!)}</label>)}
          </div>
        </Panel>}

        <Panel bodyClass="px-4 py-1" title={L('同步队列', 'Sync queue')} actions={<div className="flex flex-wrap gap-2">
          <select aria-label={L('研究', 'Study')} className={cn(field, 'w-[230px]')} value={manual.researchId} onChange={(e) => setManual({ ...manual, researchId: e.target.value })}><option value="">{L('选一个研究手动归档…', 'Archive a study manually…')}</option>{(studies ?? []).map((r) => <option key={r.id} value={r.id}>{String(r.title).slice(0, 40)}</option>)}</select>
          <select aria-label={L('里程碑', 'Milestone')} className={field} value={manual.milestone} onChange={(e) => setManual({ ...manual, milestone: e.target.value })}>{Object.keys(MILESTONE_ZH).map((m) => <option key={m} value={m}>{L(MILESTONE_ZH[m]!, MILESTONE_LABEL[m]!)}</option>)}</select>
          <Button size="sm" variant="outline" disabled={!manual.researchId || busy} onClick={() => void act(async () => { const r = await api('/github-sync/enqueue', { json: manual }); return L(JOB_ZH[r.status] ?? r.status, JOB_LABEL[r.status] ?? r.status); })}>{L('加入队列', 'Queue')}</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(async () => L(`重试了 ${(await api('/github-sync/retry-failed', { json: {} })).retried} 个`, 'Retried failed jobs'))}>{L('重试失败项', 'Retry failed')}</Button>
        </div>}>
          {jobs && !jobs.length && <Empty icon={<GitBranch size={20} />} title={L('还没有同步任务', 'No sync jobs yet')}>{L('Lean 验证通过、找到反例、论文通过终审、研究完成时会自动生成任务。', 'Jobs are created when Lean passes, a counterexample is confirmed, the paper passes final review or a study completes.')}</Empty>}
          {(jobs ?? []).map((j) => (
            <div key={j.id} className="border-t border-line py-2 text-[12px] first:border-t-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={JOB_TONE[j.status] ?? 'plain'}>{L(JOB_ZH[j.status] ?? j.status, JOB_LABEL[j.status] ?? j.status)}</Badge>
                <Badge tone="plain">{L(MILESTONE_ZH[j.milestone] ?? j.milestone, MILESTONE_LABEL[j.milestone] ?? j.milestone)}</Badge>
                <span className="font-medium">{j.title}</span>
                <span className="mono text-ink-3">{j.branch} · {fmtTime(j.created_at)}{j.commit_sha ? ` · ${String(j.commit_sha).slice(0, 7)}` : ''}{j.attempts > 1 ? ` · ${L('尝试', 'attempts')} ${j.attempts}` : ''}</span>
                <span className="ml-auto flex gap-1">
                  {j.hasDiff && <Button size="sm" variant="ghost" onClick={() => void showDiff(j.id)}>{L('看差异', 'Diff')}</Button>}
                  {j.status === 'AWAITING_APPROVAL' && <Button size="sm" variant="primary" disabled={busy} onClick={() => void jobAct(j.id, 'approve')}>{L('批准推送', 'Approve push')}</Button>}
                  {(j.status === 'FAILED' || j.status === 'CONFLICT' || j.status === 'BLOCKED') && <Button size="sm" variant="outline" disabled={busy} onClick={() => void jobAct(j.id, 'retry')}>{L('重试', 'Retry')}</Button>}
                  {!['PUSHED', 'PR_OPENED', 'SKIPPED'].includes(j.status) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void jobAct(j.id, 'discard')}>{L('放弃', 'Discard')}</Button>}
                </span>
              </div>
              {j.error && <div className="mt-1 whitespace-pre-wrap text-ink-2">{j.error}</div>}
              {j.pr_url && <a className="mt-1 inline-flex items-center gap-1 text-accent" href={j.pr_url} target="_blank" rel="noreferrer"><GitPullRequest size={12} />{j.pr_url}</a>}
              {diff && diff.id === j.id && <Code className="mt-2 max-h-[320px] overflow-auto">{diff.text || L('（无差异）', '(no diff)')}</Code>}
            </div>
          ))}
        </Panel>

        {c?.bound && <div className="grid gap-4 md:grid-cols-2">
          <Panel bodyClass="px-4 py-2" title={L('研究分支提交记录', 'Research-branch commits')}>{(commits ?? []).length ? commits!.map((x) => <div key={x.sha} className="border-t border-line py-1 text-[12px] first:border-t-0"><span className="mono text-ink-3">{x.sha.slice(0, 7)} · {fmtTime(x.date)}</span> {x.subject}</div>) : <div className="text-[12px] text-ink-3">—</div>}</Panel>
          <Panel bodyClass="px-4 py-2" title="Pull requests">{(prs ?? []).length ? prs!.map((p) => <div key={p.number} className="border-t border-line py-1 text-[12px] first:border-t-0"><Badge tone={p.state === 'OPEN' ? 'run' : p.state === 'MERGED' ? 'ok' : 'idle'}>{p.state}</Badge> <a className="text-accent" href={p.url} target="_blank" rel="noreferrer">#{p.number} {p.title}</a></div>) : <div className="text-[12px] text-ink-3">—</div>}</Panel>
        </div>}
        </div>
      </div>
    </div>
  );
}
