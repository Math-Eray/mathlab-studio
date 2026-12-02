/**
 * Experience Library (persistent mathematical experience across studies) and GitHub Research Sync.
 * Both read the engine's records only; GitHub authentication stays with `gh`/`git` (no tokens in the UI).
 */
import { useState } from 'react';
import { BookMarked, GitBranch, GitPullRequest } from 'lucide-react';
import { api, useResource, fmtTime } from '../api';
import { Badge, Button, Code, Empty, KV, Panel, Stat, Tex, cn } from '../ui';

const field = 'rounded-[7px] border border-line bg-panel-2 px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent';
const TRUSTED = new Set(['FORMALLY_VERIFIED', 'EXACT_COMPUTATION', 'SOURCE_BACKED']);
const STATUS_LABEL: Record<string, string> = { FORMALLY_VERIFIED: 'Lean-verified', EXACT_COMPUTATION: 'Exact computation', RIGOROUS_PROOF_REVIEWED: 'Rigorous proof, reviewed', SOURCE_BACKED: 'Source-backed', CONDITIONAL: 'Conditional', HEURISTIC: 'Heuristic', UNVERIFIED: 'Unverified', REFUTED: 'Refuted' };
const CAT_LABEL: Record<string, string> = { theorem: 'Theorem', lemma: 'Lemma', 'proven-method': 'Proven method', 'failed-method': 'Failed method', counterexample: 'Counterexample', 'computation-technique': 'Computation technique', 'search-algorithm': 'Search algorithm', 'search-reduction': 'Search pruning', reduction: 'Reduction', 'dead-end': 'Dead end', 'lean-experience': 'Lean experience', 'review-error': 'Review error', 'known-literature': 'Known literature', 'open-problem': 'Open problem', transferable: 'Transferable insight' };
const DOMAINS: Array<[string, string]> = [['number-theory', 'Number theory'], ['combinatorics', 'Combinatorics'], ['analysis', 'Analysis'], ['algebra', 'Algebra'], ['geometry', 'Geometry'], ['probability', 'Probability'], ['general', 'General']];
const statusTone = (s: string) => (TRUSTED.has(s) ? 'ok' : s === 'REFUTED' ? 'bad' : s === 'RIGOROUS_PROOF_REVIEWED' || s === 'CONDITIONAL' ? 'run' : 'warn') as 'ok' | 'bad' | 'run' | 'warn';
const statusText = (s: string) => STATUS_LABEL[s] ?? s;

// ─── Experience Library ─────────────────────────────────────────────────────────
export function ExperiencePage() {
  const [q, setQ] = useState(''); const [cat, setCat] = useState(''); const [dom, setDom] = useState(''); const [st, setSt] = useState(''); const [proj, setProj] = useState(''); const [revoked, setRevoked] = useState(false);
  const qs = new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(cat ? { category: cat } : {}), ...(dom ? { domain: dom } : {}), ...(st ? { status: st } : {}), ...(proj ? { project: proj } : {}), ...(revoked ? { revoked: '1' } : {}) }).toString();
  const { data, reload } = useResource<{ entries: any[]; stats: any }>(`/experiences?${qs}`, 0);
  const { data: meta } = useResource<{ categories: string[]; statuses: string[]; memoryDir: string; projects: Array<{ id: string; title: string | null }> }>('/experiences/meta', 0);
  const [open, setOpen] = useState<string>(); const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string }>(); const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<string>) => { setBusy(true); setMsg(undefined); try { setMsg({ tone: 'ok', text: await fn() }); reload(); } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); } finally { setBusy(false); } };
  const distill = () => act(async () => { const r = await api<any[]>('/experiences/distill', { json: {} }); const n = r.reduce((a, x) => a + x.created.length + x.versioned.length, 0); return `Distilled ${r.length} studies; ${n} entries created or updated`; });
  const exportMd = () => act(async () => { const r = await api('/experiences/export-markdown', { json: {} }); return `Wrote ${r.entries} entries to ${r.dir}`; });
  const exportZip = () => act(async () => { const r = await api<{ zip: string; entries: number }>('/experiences/export-bundle', { json: {} }); const f = r.zip.split('/').pop()!; const a = document.createElement('a'); a.href = `/api/v1/experiences/bundle/download?file=${encodeURIComponent(f)}`; a.download = f; a.click(); return `Exported ${r.entries} entries: ${r.zip}`; });
  const importZip = (file: File) => act(async () => {
    const buf = new Uint8Array(await file.arrayBuffer()); let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const r = await api('/experiences/import-bundle', { json: { base64: btoa(bin) } }).catch((e) => { throw e; });
    const x = r.experiences ?? {};
    return `Imported ${x.imported?.length ?? 0}, unchanged ${x.unchanged ?? 0}, conflicts ${x.conflicts?.length ?? 0}; restored ${r.researchRestored.length} studies (paused; evidence must be re-verified here)`;
  });
  const s = data?.stats;
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-6 pb-3 pt-5">
        <div className="flex flex-wrap items-center gap-2"><h1 className="mr-2 text-[20px] font-semibold tracking-tight">{'Experience library'}</h1>
          <input aria-label={'Search'} className={cn(field, 'ml-auto w-[280px]')} placeholder={'Search statements, methods, tags…'} value={q} onChange={(e) => setQ(e.target.value)} />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void distill()}>{'Distill now'}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void exportMd()}>{'Write Markdown'}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void exportZip()}>{'Export zip'}</Button>
          <label className={cn('inline-flex h-7 cursor-pointer items-center rounded-[7px] border border-line px-2.5 text-[12px] hover:bg-panel-2', busy && 'pointer-events-none opacity-50')}>{'Import zip'}<input type="file" accept=".zip" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importZip(f); e.target.value = ''; }} /></label>
        </div>
        <p className="mt-1 text-[12px] text-ink-3">{'Distilled automatically when studies change state. Only Lean-verified, exactly computed or source-backed entries are trusted; everything else is a lead and is labelled as such for the models. Imported entries always start unverified.'} {meta && <span className="mono">{meta.memoryDir}</span>}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <select aria-label={'Category'} className={field} value={cat} onChange={(e) => setCat(e.target.value)}><option value="">{'All categories'}</option>{meta?.categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <select aria-label={'Domain'} className={field} value={dom} onChange={(e) => setDom(e.target.value)}><option value="">{'All domains'}</option>{DOMAINS.map(([k, en]) => <option key={k} value={k}>{en}</option>)}</select>
          <select aria-label={'Status'} className={field} value={st} onChange={(e) => setSt(e.target.value)}><option value="">{'All statuses'}</option>{meta?.statuses.map((x) => <option key={x} value={x}>{statusText(x)}</option>)}</select>
          <select aria-label={'Project'} className={field} value={proj} onChange={(e) => setProj(e.target.value)}><option value="">{'All projects'}</option>{meta?.projects.map((p) => <option key={p.id} value={p.id}>{(p.title ?? p.id).slice(0, 50)}</option>)}</select>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-ink-2"><input type="checkbox" checked={revoked} onChange={(e) => setRevoked(e.target.checked)} />{'Show revoked'}</label>
        </div>
      </header>
      {msg && <div className={cn('px-6 py-1.5 text-[12px]', msg.tone === 'bad' ? 'text-bad' : 'text-ok')}>{msg.text}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
        {s && <div className="mb-3 grid grid-cols-4 gap-2"><Stat label={'Entries'} value={s.total} /><Stat label={'Trusted'} value={s.trusted} tone="ok" /><Stat label={'Leads'} value={s.leads} tone="warn" /><Stat label={'Revoked'} value={s.revoked} tone="bad" /></div>}
        {data && !data.entries.length && <Empty icon={<BookMarked size={20} />} title={'No experience yet'}>{'Entries appear as studies progress, or click “Distill now”.'}</Empty>}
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
        <Badge tone="plain">{CAT_LABEL[e.category] ?? e.category}</Badge>
        {e.needsReview && <Badge tone="warn">{'needs review'}</Badge>}
        {e.origin === 'imported' && <Badge tone="idle">{'imported'}{e.claimedVerification ? ` · ${'claimed'} ${e.claimedVerification}` : ''}</Badge>}
        <span className="ml-auto text-ink-3">{(e.sourceTitle ?? e.sourceResearch ?? '').slice(0, 40)}</span>
      </button>
      <div className="px-3 pb-2 text-[13px]"><Tex>{String(e.statement).slice(0, open ? 4000 : 280)}</Tex></div>
      {open && (
        <div className="border-t border-line px-3 py-2 text-[12px]">
          <div className="grid grid-cols-2 gap-x-6">
            <KV k={'Domain'} v={e.domain} /><KV k={'Tags'} v={(e.tags ?? []).join(', ') || '—'} />
            <KV k={'Created'} v={fmtTime(e.createdAt)} /><KV k={'Last verified'} v={fmtTime(e.lastVerifiedAt)} />
            <KV k={'Lean theorem'} v={e.leanTheorem ?? '—'} mono /><KV k={'Supersedes'} v={e.supersedes ?? '—'} mono />
          </div>
          {e.conditions && <p className="mt-2"><b>{'Applicable conditions'}: </b><Tex>{e.conditions}</Tex></p>}
          {e.method && <p className="mt-1"><b>{'Method'}: </b><Tex>{e.method}</Tex></p>}
          {e.justification && <p className="mt-1"><b>{'Justification'}: </b><Tex>{e.justification}</Tex></p>}
          {e.limitations && <p className="mt-1"><b>{'Known limitations'}: </b><Tex>{e.limitations}</Tex></p>}
          {e.revokedAt && <p className="mt-1 text-bad">{'Revoked'} {fmtTime(e.revokedAt)}: {e.revokeReason}</p>}
          <Code className="mt-2 max-h-[160px] overflow-auto">{JSON.stringify(e.evidence, null, 2)}</Code>
          {d && <div className="mt-2 grid grid-cols-2 gap-4">
            <div><div className="font-medium">{'Versions'}</div>{d.versions.length ? d.versions.map((v) => <div key={v.version} className="mono text-[11px] text-ink-3">v{v.version} · {v.verification} · {fmtTime(v.lastVerifiedAt ?? v.createdAt)}</div>) : <div className="text-ink-3">—</div>}</div>
            <div><div className="font-medium">{'Used by'}</div>{d.uses.length ? d.uses.slice(0, 8).map((u, i) => <div key={i} className="mono text-[11px] text-ink-3">{u.research_id} · {u.purpose} · {fmtTime(u.used_at)}</div>) : <div className="text-ink-3">—</div>}</div>
          </div>}
          {!e.revokedAt && <div className="mt-2 flex gap-2"><input className={cn(field, 'flex-1')} placeholder={'Reason (required; dependants are flagged and the research graph re-evaluated)'} value={reason} onChange={(x) => setReason(x.target.value)} /><Button size="sm" variant="danger" disabled={reason.trim().length < 3} onClick={() => void revoke()}>{'Revoke'}</Button></div>}
          {err && <div className="mt-1 text-bad">{err}</div>}
        </div>
      )}
    </div>
  );
}

// ─── GitHub Research Sync ───────────────────────────────────────────────────────
const MODES: Array<[string, string, string]> = [
  ['local-only', 'Local only', 'Nothing goes to GitHub.'],
  ['review-before-push', 'Review before push (recommended)', 'Commits locally; you approve each push after reviewing the diff.'],
  ['auto-milestone', 'Auto milestone sync', 'Verified milestones are pushed to the research branch automatically.'],
  ['auto-pr', 'Auto PR', 'Also opens or updates a pull request (never merges).'],
];
const MILESTONE_LABEL: Record<string, string> = { lemma: 'Lemma', theorem: 'Theorem', subproblem: 'Subproblem', 'case-classification': 'Case classification', computation: 'Computation', bound: 'Bound', counterexample: 'Counterexample', formal: 'Lean formalization', algorithm: 'Algorithm', 'paper-draft': 'Paper draft', 'paper-final': 'Final paper', 'research-summary': 'Research summary', memory: 'Experience library' };
const JOB_TONE: Record<string, 'ok' | 'run' | 'warn' | 'bad' | 'idle'> = { PUSHED: 'ok', PR_OPENED: 'ok', AWAITING_APPROVAL: 'run', PENDING: 'run', LOCAL_ONLY: 'idle', SKIPPED: 'idle', DUPLICATE: 'idle', FAILED: 'bad', BLOCKED: 'bad', CONFLICT: 'warn' };
const JOB_LABEL: Record<string, string> = { PUSHED: 'Pushed', PR_OPENED: 'PR opened', AWAITING_APPROVAL: 'Awaiting your approval', PENDING: 'Queued', LOCAL_ONLY: 'Local only', SKIPPED: 'Skipped', DUPLICATE: 'No change', FAILED: 'Failed (can retry)', BLOCKED: 'Blocked by a check', CONFLICT: 'Remote conflict' };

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
  const save = (patch: Record<string, unknown>) => act(async () => { await api('/github-sync/config', { method: 'PUT', json: patch }); return 'Saved'; });
  const jobAct = (id: string, what: 'approve' | 'retry' | 'discard') => act(async () => { const j = await api(`/github-sync/jobs/${id}/${what}`, { json: {} }); return `${JOB_LABEL[j.status] ?? j.status}${j.error ? ` — ${j.error}` : ''}`; });
  const showDiff = async (id: string) => { if (diff?.id === id) return setDiff(undefined); const j = await api(`/github-sync/jobs/${id}`); setDiff({ id, text: j.diff ?? '' }); };
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-6 pb-3 pt-5">
        <h1 className="text-[20px] font-semibold tracking-tight">{'GitHub research sync'}</h1>
        <p className="mt-1 text-[12px] text-ink-3">{'Archives verified research milestones into your research repository (e.g. Math-Eray/001). Writes only the research branch, never force-pushes or touches main or unrelated files; authentication stays with gh / git and no token is read.'}</p>
      </header>
      {msg && <div className={cn('px-6 py-1.5 text-[12px]', msg.tone === 'bad' ? 'text-bad' : 'text-ok')}>{msg.text}</div>}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-3">
        <Panel title={'Repository'} sub={c?.bound ? `Bound to ${c.repo}` : 'Not bound — nothing is written until you bind one'}>
          <div className="grid grid-cols-2 gap-x-6 text-[12px]">
            <KV k={'GitHub sign-in'} v={st ? <Badge tone={st.auth?.ok ? 'ok' : 'bad'}>{st.auth?.detail}</Badge> : '…'} />
            <KV k={'Write access'} v={st ? <Badge tone={st.access?.push ? 'ok' : 'warn'}>{st.access?.detail}</Badge> : '…'} />
            <KV k={'Local clone'} v={c?.localClonePath} mono /><KV k={'Visibility'} v={c?.visibility ?? st?.access?.visibility ?? '—'} />
          </div>
          {!st?.auth?.ok && <p className="mt-2 text-[12px] text-ink-2">{'Run '}<code className="mono">gh auth login</code>{' in a terminal, then refresh this page.'}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input className={cn(field, 'w-[220px]')} placeholder={c?.repo ?? 'Math-Eray/001'} value={repo} onChange={(e) => setRepo(e.target.value)} />
            <label className="inline-flex items-center gap-1.5 text-[12px]"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />{'I confirm MathLab may write to this repository’s research branch'}</label>
            <Button size="sm" variant="primary" disabled={!confirm || busy} onClick={() => void act(async () => { const r = await api('/github-sync/bind', { json: { repo: (repo.trim() || c?.repo || 'Math-Eray/001'), confirm: true } }); return r.detail; })}>{'Bind'}</Button>
            {c?.bound && <Button size="sm" variant="ghost" onClick={() => void act(async () => { await api('/github-sync/unbind', { json: {} }); return 'Unbound'; })}>{'Unbind'}</Button>}
          </div>
        </Panel>

        {c && <Panel title={'Sync policy'}>
          <div className="grid grid-cols-2 gap-2">
            {MODES.map(([id, en, den]) => (
              <button key={id} onClick={() => void save({ mode: id })} className={cn('rounded-[9px] border px-3 py-2 text-left text-[12px]', c.mode === id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-panel-2')}>
                <div className="font-medium">{en}</div><div className="text-ink-3">{den}</div>
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[12px]">
            <label className="inline-flex items-center gap-1.5">{'Research branch'} <input className={cn(field, 'w-[180px]')} defaultValue={c.researchBranch} onBlur={(e) => e.target.value !== c.researchBranch && void save({ researchBranch: e.target.value.trim() })} /></label>
            <label className="inline-flex items-center gap-1.5">{'Default branch'} <input className={cn(field, 'w-[110px]')} defaultValue={c.defaultBranch} onBlur={(e) => e.target.value !== c.defaultBranch && void save({ defaultBranch: e.target.value.trim() })} /></label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={c.prPolicy === 'on-milestone'} onChange={(e) => void save({ prPolicy: e.target.checked ? 'on-milestone' : 'none' })} />{'Keep a PR open after pushing'}</label>
            <Button size="sm" variant={c.paused ? 'primary' : 'outline'} onClick={() => void save({ paused: !c.paused })}>{c.paused ? 'Resume sync' : 'Pause sync'}</Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
            <span className="text-ink-3">{'Allowed milestones:'}</span>
            {Object.keys(MILESTONE_LABEL).map((m) => <label key={m} className="inline-flex items-center gap-1"><input type="checkbox" checked={c.allowedCategories.includes(m)} onChange={(e) => void save({ allowedCategories: e.target.checked ? [...c.allowedCategories, m] : c.allowedCategories.filter((x: string) => x !== m) })} />{MILESTONE_LABEL[m]}</label>)}
          </div>
        </Panel>}

        <Panel title={'Sync queue'} actions={<div className="flex gap-2">
          <select aria-label={'Study'} className={field} value={manual.researchId} onChange={(e) => setManual({ ...manual, researchId: e.target.value })}><option value="">{'Archive a study manually…'}</option>{(studies ?? []).map((r) => <option key={r.id} value={r.id}>{String(r.title).slice(0, 40)}</option>)}</select>
          <select aria-label={'Milestone'} className={field} value={manual.milestone} onChange={(e) => setManual({ ...manual, milestone: e.target.value })}>{Object.keys(MILESTONE_LABEL).map((m) => <option key={m} value={m}>{MILESTONE_LABEL[m]}</option>)}</select>
          <Button size="sm" variant="outline" disabled={!manual.researchId || busy} onClick={() => void act(async () => { const r = await api('/github-sync/enqueue', { json: manual }); return r.status; })}>{'Queue'}</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(async () => 'Retried failed jobs')}>{'Retry failed'}</Button>
        </div>}>
          {jobs && !jobs.length && <Empty icon={<GitBranch size={20} />} title={'No sync jobs yet'}>{'Jobs are created when Lean passes, a counterexample is confirmed, the paper passes final review or a study completes.'}</Empty>}
          {(jobs ?? []).map((j) => (
            <div key={j.id} className="border-t border-line py-2 text-[12px] first:border-t-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={JOB_TONE[j.status] ?? 'plain'}>{JOB_LABEL[j.status] ?? j.status}</Badge>
                <Badge tone="plain">{MILESTONE_LABEL[j.milestone] ?? j.milestone}</Badge>
                <span className="font-medium">{j.title}</span>
                <span className="mono text-ink-3">{j.branch} · {fmtTime(j.created_at)}{j.commit_sha ? ` · ${String(j.commit_sha).slice(0, 7)}` : ''}{j.attempts > 1 ? ` · ${'attempts'} ${j.attempts}` : ''}</span>
                <span className="ml-auto flex gap-1">
                  {j.hasDiff && <Button size="sm" variant="ghost" onClick={() => void showDiff(j.id)}>{'Diff'}</Button>}
                  {j.status === 'AWAITING_APPROVAL' && <Button size="sm" variant="primary" disabled={busy} onClick={() => void jobAct(j.id, 'approve')}>{'Approve push'}</Button>}
                  {(j.status === 'FAILED' || j.status === 'CONFLICT' || j.status === 'BLOCKED') && <Button size="sm" variant="outline" disabled={busy} onClick={() => void jobAct(j.id, 'retry')}>{'Retry'}</Button>}
                  {!['PUSHED', 'PR_OPENED', 'SKIPPED'].includes(j.status) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void jobAct(j.id, 'discard')}>{'Discard'}</Button>}
                </span>
              </div>
              {j.error && <div className="mt-1 whitespace-pre-wrap text-ink-2">{j.error}</div>}
              {j.pr_url && <a className="mt-1 inline-flex items-center gap-1 text-accent" href={j.pr_url} target="_blank" rel="noreferrer"><GitPullRequest size={12} />{j.pr_url}</a>}
              {diff && diff.id === j.id && <Code className="mt-2 max-h-[320px] overflow-auto">{diff.text || '(no diff)'}</Code>}
            </div>
          ))}
        </Panel>

        {c?.bound && <div className="grid grid-cols-2 gap-3">
          <Panel title={'Research-branch commits'}>{(commits ?? []).length ? commits!.map((x) => <div key={x.sha} className="border-t border-line py-1 text-[12px] first:border-t-0"><span className="mono text-ink-3">{x.sha.slice(0, 7)} · {fmtTime(x.date)}</span> {x.subject}</div>) : <div className="text-[12px] text-ink-3">—</div>}</Panel>
          <Panel title="Pull requests">{(prs ?? []).length ? prs!.map((p) => <div key={p.number} className="border-t border-line py-1 text-[12px] first:border-t-0"><Badge tone={p.state === 'OPEN' ? 'run' : p.state === 'MERGED' ? 'ok' : 'idle'}>{p.state}</Badge> <a className="text-accent" href={p.url} target="_blank" rel="noreferrer">#{p.number} {p.title}</a></div>) : <div className="text-[12px] text-ink-3">—</div>}</Panel>
        </div>}
      </div>
    </div>
  );
}
