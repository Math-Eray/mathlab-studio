/**
 * Continue existing research from a GitHub repository: choose repository + branch → discovered projects →
 * recovery report (what is established, on which evidence, what is open, what failed, what could not be recovered)
 * → pick a direction → continue. Repository claims stay “imported” until MathLab re-verifies them.
 */
import { useEffect, useMemo, useState } from 'react';
import { FileText, FolderGit2, RefreshCw } from 'lucide-react';
import { api, fmtTime, useResource } from '../api';
import { Badge, Button, Code, Drawer, Empty, Entry, PageHeader, StatStrip, Tabs, Tex, cn, fieldClass, type Tone } from '../ui';
import { go } from '../App';

const STATUS: Record<string, [string, Tone]> = { PROVED: ['Proved', 'ok'], PARTIAL: ['Partial', 'warn'], CONDITIONAL: ['Conditional', 'warn'], OPEN: ['Open', 'idle'], REFUTED: ['Refuted', 'bad'], SUBMITTED: ['Submitted', 'ok'], UNKNOWN: ['Unknown', 'idle'] };
const EVIDENCE: Record<string, [string, Tone]> = {
  LEAN_REBUILT: ['Rebuilt in Lean here', 'ok'], LEAN_FOUND_NOT_REBUILT: ['Lean present, not rebuilt', 'run'], LEAN_HAS_SORRY: ['sorry in Lean', 'warn'],
  LEAN_MISSING: ['Cited Lean not found', 'bad'], LEAN_AXIOM: ['Non-standard axioms', 'bad'], NOT_REPRODUCED: ['Computation not reproduced', 'idle'],
  PAPER_ONLY: ['Written proof only', 'idle'], LITERATURE: ['Literature', 'idle'], CONDITIONAL: ['Conditional', 'warn'], UNSUPPORTED: ['No evidence', 'idle'],
};
const MODE: Record<string, string> = { 'local-checkpoint': 'Exact continuation (study exists here)', 'bundle-checkpoint': 'From a memory bundle (evidence re-verified)', reconstruct: 'Reconstructed from the repository (not an old session)' };
const KIND: Record<string, string> = { subproblem: 'Open subproblem', overall: 'Overall conjecture', 'improve-theorem': 'Improve a proof', generalize: 'Generalize', 'lean-completion': 'Complete Lean', certificates: 'Strengthen certificates', 'related-open': 'Related open problem' };

export function ContinueResearch() {
  const { data: repos, error: repoErr } = useResource<{ default: string; repos: Array<{ repo: string; private: boolean; pushedAt: string }> }>('/recovery/repos', 0);
  const [repo, setRepo] = useState('Math-Eray/001');
  const [branch, setBranch] = useState<string>();
  const [scan, setScan] = useState<any>();
  const [busy, setBusy] = useState<string>();
  const [err, setErr] = useState<string>();
  const [sel, setSel] = useState<string>();
  const [rec, setRec] = useState<any>();
  const read = async (b?: string) => {
    setBusy('scan'); setErr(undefined); setRec(undefined); setSel(undefined);
    try { const s = await api('/recovery/scan', { json: { repo: repo.trim(), branch: b } }); setScan(s); setBranch(s.snapshot.branch); } catch (e) { setErr((e as Error).message); } finally { setBusy(undefined); }
  };
  const recover = async (key: string) => {
    setSel(key); setBusy('recover'); setErr(undefined); setRec(undefined);
    try { setRec(await api('/recovery/recover', { json: { repo: scan.snapshot.repo, branch: scan.snapshot.branch, projectKey: key } })); } catch (e) { setErr((e as Error).message); } finally { setBusy(undefined); }
  };
  useEffect(() => { if (rec) document.getElementById('recovery-report')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }, [rec]);
  const project = scan?.projects.find((p: any) => p.key === sel);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1160px] px-7 py-10">
        <button onClick={() => go('new')} className="text-[12.5px] text-ink-3 hover:text-ink">← {'New research'}</button>
        <PageHeader className="mt-3" title={'Continue existing research'}>
          {'MathLab only reads the repository: README, project folders, Lean, papers, scripts and certificates, each recorded with its commit and hash. Results the repository calls proved stay “imported, unverified” until re-verified here.'}
        </PageHeader>

        <section className="mt-8 flex flex-wrap items-end gap-3">
          <label className="flex min-w-[260px] flex-1 flex-col gap-1.5">
            <span className="text-[12.5px] text-ink-2">{'Repository'}</span>
            <input list="repo-list" className={fieldClass} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" />
            <datalist id="repo-list">{(repos?.repos ?? []).map((r) => <option key={r.repo} value={r.repo}>{r.private ? 'private' : ''}</option>)}</datalist>
          </label>
          {scan && (
            <label className="flex w-[200px] flex-col gap-1.5">
              <span className="text-[12.5px] text-ink-2">{'Branch'}</span>
              <select className={fieldClass} value={branch} onChange={(e) => { setBranch(e.target.value); void read(e.target.value); }}>
                {scan.branches.map((b: string) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
          )}
          <Button variant="primary" disabled={!/^[\w.-]+\/[\w.-]+$/.test(repo.trim()) || busy === 'scan'} onClick={() => void read(branch)}>
            <RefreshCw size={14} className={cn(busy === 'scan' && 'animate-spin')} />{scan ? 'Read again' : 'Read repository'}
          </Button>
        </section>
        {repoErr && <p className="mt-2 text-[12.5px] text-ink-3">{'Could not list repositories ('}{repoErr}{'); you can still type one.'}</p>}
        {err && <p className="mt-3 rounded-[10px] border border-bad/30 px-3 py-2 text-[13px] text-bad">{err}</p>}
        {scan && <p className="mono mt-3 text-[12px] text-ink-3">{scan.snapshot.repo} @ {scan.snapshot.commit.slice(0, 12)} · {scan.snapshot.branch} · {fmtTime(scan.snapshot.commitDate)}{scan.snapshot.offline ? ' · offline: last copy' : ''}</p>}

        {scan && (
          <section className="mt-6">
            <h2 className="display text-[26px] text-ink">{`Projects (${scan.projects.length})`}</h2>
            {!scan.projects.length && <Empty title={'No research projects recognised'}>{'MathLab looks for a README overview table, project folders under results/, and OEIS ids in file names.'}</Empty>}
            <div className="mt-3 overflow-hidden rounded-[14px] border border-line bg-panel">
              {scan.projects.map((p: any, i: number) => {
                const st = STATUS[p.status] ?? STATUS.UNKNOWN!;
                return (
                  <div key={p.key} className={cn(i > 0 && 'border-t border-line')}>
                    <Entry active={sel === p.key} onClick={() => void recover(p.key)} left={<div className="flex flex-col items-start gap-2"><span className="mono text-[12.5px] text-ink">{p.id}</span><Badge tone={p.status === 'PROVED' ? 'plain' : st[1]} className={p.status === 'PROVED' ? 'text-gold' : ''}>{st[0]}</Badge></div>}>
                      <div className="text-[15.5px] font-semibold leading-snug text-ink"><Tex>{p.title}</Tex></div>
                      {p.conjecture && <div className="mt-1 line-clamp-2 text-[13.5px] text-ink-2"><Tex>{p.conjecture}</Tex></div>}
                      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-3">
                        <span>{p.domain}</span><span>{`${p.results.length} results`}</span><span>{`${p.open.length} open`}</span>
                        <span>Lean {p.leanFiles.length}</span><span>{`${p.papers.length} papers`}</span>{p.lastUpdate && <span>{'updated '}{fmtTime(p.lastUpdate)}</span>}
                      </div>
                      <div className="mt-2 text-[12.5px] text-ink-2">{MODE[p.recovery.mode]}</div>
                      {p.existing && <div className="mt-2 text-[12.5px] text-warn">{'Already continued as: '}<a className="underline" href={`#/r/${p.existing.researchId}`} onClick={(e) => e.stopPropagation()}>{p.existing.title}</a></div>}
                    </Entry>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {busy === 'recover' && <p className="mt-6 text-[13px] text-ink-3">{'Reading the project files and writing the recovery report…'}</p>}
        {rec && project && <RecoveryReport key={rec.reportDir} rec={rec} project={project} snapshot={scan.snapshot} />}
      </div>
    </div>
  );
}

function RecoveryReport({ rec, project, snapshot }: { rec: { result: any; reportDir: string }; project: any; snapshot: any }) {
  const r = rec.result;
  const [tab, setTab] = useState<'plan' | 'results' | 'open' | 'failed' | 'gaps' | 'files'>('plan');
  const [opt, setOpt] = useState<string>(r.recommended ?? r.plan[0]?.id);
  const [claim, setClaim] = useState<any>();
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [mode, setMode] = useState<'exploratory' | 'strict-formal'>('exploratory');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ tone: Tone; text: string; dup?: any }>();
  const { data: rebuild, reload: reloadRebuild } = useResource<any>(`/recovery/rebuild?projectKey=${encodeURIComponent(project.key)}`, 0);
  useEffect(() => { if (rebuild?.state !== 'running') return; const h = setInterval(reloadRebuild, 5000); return () => clearInterval(h); }, [rebuild?.state, reloadRebuild]);
  const established = useMemo(() => [...r.verified, ...r.unverified, ...r.conditional], [r]);
  const go2 = async (force = false) => {
    setBusy(true); setMsg(undefined);
    try {
      const res = await api('/recovery/continue', { json: { repo: snapshot.repo, branch: snapshot.branch, projectKey: project.key, optionId: opt, autoStart: true, force, mode } });
      if (res.duplicateOf) setMsg({ tone: 'warn', text: `This project was already continued: ${res.duplicateOf.title}`, dup: res.duplicateOf });
      else go(`r/${res.researchId}`);
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); } finally { setBusy(false); }
  };
  const openFile = async (name: string) => { const text = await api<string>(`/recovery/report?dir=${encodeURIComponent(rec.reportDir)}&file=${name}`); setFile({ name, text: typeof text === 'string' ? text : JSON.stringify(text, null, 2) }); };
  const claimRow = (c: any) => {
    const e = EVIDENCE[c.evidence] ?? EVIDENCE.UNSUPPORTED!;
    return (
      <button key={c.id} onClick={() => setClaim(c)} className="flex w-full items-start gap-4 px-5 py-3.5 text-left transition-colors hover:bg-panel-2/70">
        <span className="w-[18px] shrink-0 pt-0.5 text-[13px]">{c.mark || '·'}</span>
        <span className="min-w-0 flex-1 overflow-hidden text-[13.5px] leading-relaxed text-ink [overflow-wrap:anywhere]"><Tex>{c.statement}</Tex></span>
        <Badge tone={e[1]} className="mt-0.5 shrink-0">{e[0]}</Badge>
      </button>
    );
  };

  return (
    <section id="recovery-report" className="mt-12 scroll-mt-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-t border-line pt-8">
        <div className="min-w-0">
          <h2 className="display text-[32px] leading-tight text-ink"><Tex>{project.title}</Tex></h2>
          <p className="mt-1 text-[13.5px] text-ink-2">{MODE[r.mode]} · <span className="mono text-[12px]">{snapshot.repo}@{r.commit.slice(0, 12)}</span></p>
        </div>
        <div className="flex flex-wrap gap-2">
          {['IMPORT_REPORT.md', 'RESEARCH_SUMMARY.md', 'RESEARCH_PLAN.md'].map((f) => <Button key={f} size="sm" variant="ghost" onClick={() => void openFile(f)}><FileText size={13} />{f.replace('.md', '')}</Button>)}
        </div>
      </div>
      <StatStrip className="mt-5" items={[
        { label: 'Verified here', value: r.verified.length, tone: r.verified.length ? 'ok' : undefined, hint: 'Lean rebuilt on this machine' },
        { label: 'Imported, unverified', value: r.unverified.length, hint: 'The repository’s claims' },
        { label: 'Conditional', value: r.conditional.length },
        { label: 'Open', value: r.open.length, tone: r.open.length ? 'warn' : undefined },
      ]} />
      <Tabs className="mt-6 border-b border-line" value={tab} onChange={setTab} tabs={[
        { id: 'plan', label: 'Next step', count: r.plan.length }, { id: 'results', label: 'Results', count: established.length }, { id: 'open', label: 'Open', count: r.open.length },
        { id: 'failed', label: 'Failed approaches', count: r.failed.length }, { id: 'gaps', label: 'Not recoverable', count: r.unrecoverable.length }, { id: 'files', label: 'Files', count: r.artifacts.length },
      ]} />

      {tab === 'plan' && (
        <div className="mt-5 grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="overflow-hidden rounded-[14px] border border-line bg-panel">
            {r.plan.length === 0 && <Empty title={'No directions found'} />}
            {r.plan.map((o: any, i: number) => (
              <label key={o.id} className={cn('flex min-w-0 cursor-pointer gap-4 px-5 py-4 transition-colors hover:bg-panel-2/60', i > 0 && 'border-t border-line', opt === o.id && 'bg-accent-soft/50')}>
                <input type="radio" name="opt" className="mt-1.5 accent-[var(--ink)]" checked={opt === o.id} onChange={() => setOpt(o.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-[12px] text-ink-3">{KIND[o.kind] ?? o.kind}</span>{o.id === r.recommended && <span className="text-[12px] font-medium text-accent">{'Recommended'}</span>}<span className="mono ml-auto text-[11px] text-ink-3">{o.score.toFixed(2)}</span></span>
                  <span className="mt-1 block overflow-hidden text-[14.5px] leading-snug text-ink [overflow-wrap:anywhere]"><Tex>{o.title}</Tex></span>
                  <span className="mt-1 block text-[12.5px] text-ink-2">{o.rationale}</span>
                </span>
              </label>
            ))}
          </div>
          <aside className="flex flex-col gap-4">
            <div className="rounded-[14px] border border-line bg-panel p-4">
              <div className="text-[13px] font-semibold text-ink">{'Mode'}</div>
              <div className="mt-2 grid grid-cols-2 gap-1 rounded-[10px] border border-line bg-panel-2 p-1">
                {(['exploratory', 'strict-formal'] as const).map((m) => <button key={m} onClick={() => setMode(m)} className={cn('h-[30px] rounded-[8px] text-[12.5px]', mode === m ? 'bg-panel font-medium text-ink shadow-sm' : 'text-ink-3')}>{m === 'exploratory' ? 'Exploratory' : 'Strict formal'}</button>)}
              </div>
              <Button variant="primary" className="mt-4 w-full" disabled={busy || !opt} onClick={() => void go2(false)}>{r.mode === 'local-checkpoint' ? 'Continue this study' : 'Continue from here'}</Button>
              <p className="mt-2 text-[12px] leading-relaxed text-ink-3">{'Creates a study: imported claims enter the research graph as unverified, with failed approaches and references; new results go back to the same project under your GitHub sync policy.'}</p>
              {msg && <div className={cn('mt-3 text-[12.5px]', msg.tone === 'bad' ? 'text-bad' : 'text-warn')}>{msg.text}{msg.dup && <div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={() => go(`r/${msg.dup.researchId}`)}>{'Open it'}</Button><Button size="sm" variant="ghost" onClick={() => void go2(true)}>{'Start anyway'}</Button></div>}</div>}
            </div>
            <div className="rounded-[14px] border border-line bg-panel p-4">
              <div className="text-[13px] font-semibold text-ink">{'Rebuild Lean here'}</div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{r.lean.rebuildDetail}</p>
              <p className="mt-1 text-[12px] text-ink-3">{`${r.lean.files.length} files, ${r.lean.sorryCount} sorry, custom axioms: ${r.lean.customAxioms.join(', ') || 'none'}`}</p>
              <Button size="sm" variant="outline" className="mt-3" disabled={rebuild?.state === 'running' || !r.lean.files.length} onClick={() => void api('/recovery/rebuild', { json: { repo: snapshot.repo, branch: snapshot.branch, projectKey: project.key } }).then(reloadRebuild)}>
                {rebuild?.state === 'running' ? <span className="breathe">{'Rebuilding…'}</span> : 'Rebuild in the sandbox (several GB)'}
              </Button>
              {rebuild && rebuild.state !== 'idle' && rebuild.state !== 'running' && <p className={cn('mt-2 text-[12px]', rebuild.state === 'done' ? 'text-ok' : 'text-bad')}>{rebuild.detail}{rebuild.state === 'done' && ' (re-open the project to refresh the evidence)'}</p>}
            </div>
          </aside>
        </div>
      )}
      {tab === 'results' && <div className="mt-5 overflow-hidden rounded-[14px] border border-line bg-panel dashed-rule">{established.length ? established.map(claimRow) : <Empty title={'No results recorded'} />}</div>}
      {tab === 'open' && <div className="mt-5 overflow-hidden rounded-[14px] border border-line bg-panel dashed-rule">{r.open.length ? r.open.map(claimRow) : <Empty title={'No open problems recorded'} />}</div>}
      {tab === 'failed' && (
        <div className="mt-5 rounded-[14px] border border-line bg-panel px-5 py-2">
          {r.failed.length ? r.failed.map((f: any, i: number) => <div key={i} className={cn('py-3', i > 0 && 'border-t border-dashed border-line-strong')}><div className="text-[13.5px] font-medium text-ink"><Tex>{f.title}</Tex></div>{f.excerpt && <div className="mt-0.5 text-[13px] text-ink-2"><Tex>{f.excerpt}</Tex></div>}<div className="mono mt-1 text-[11px] text-ink-3">{f.path}</div></div>) : <Empty title={'No failed approaches written down'} />}
          {r.counterexamples.length > 0 && <div className="border-t border-line py-3"><div className="text-[13px] font-semibold text-ink">{'Counterexamples mentioned'}</div>{r.counterexamples.slice(0, 8).map((c: any, i: number) => <div key={i} className="mt-1 text-[12.5px] text-ink-2"><Tex>{c.text}</Tex> <span className="mono text-[11px] text-ink-3">{c.path}</span></div>)}</div>}
        </div>
      )}
      {tab === 'gaps' && <ul className="mt-5 flex flex-col gap-2">{r.unrecoverable.map((u: string, i: number) => <li key={i} className="rounded-[12px] border border-line bg-panel px-4 py-3 text-[13.5px] text-ink-2">{u}</li>)}</ul>}
      {tab === 'files' && (
        <div className="mt-5 overflow-x-auto rounded-[14px] border border-line bg-panel">
          <table className="w-full text-[12.5px]"><thead className="text-left text-ink-3"><tr><th className="px-5 py-2.5 font-normal">{'Path'}</th><th className="font-normal">{'Kind'}</th><th className="pr-5 font-normal">SHA-256</th></tr></thead>
            <tbody>{r.artifacts.map((a: any) => <tr key={a.path} className="border-t border-line"><td className="px-5 py-2"><a className="hover:underline" href={`https://github.com/${snapshot.repo}/blob/${r.commit}/${a.path}`} target="_blank" rel="noreferrer noopener">{a.path}</a></td><td className="text-ink-2">{a.kind}</td><td className="mono pr-5 text-[11px] text-ink-3">{a.sha256.slice(0, 16)}…</td></tr>)}</tbody></table>
        </div>
      )}

      <Drawer open={!!claim} onClose={() => setClaim(undefined)} title={'Evidence'}>
        {claim && (
          <div className="flex flex-col gap-4 text-[13.5px]">
            <div className="leading-relaxed text-ink"><Tex>{claim.statement}</Tex></div>
            <div><Badge tone={(EVIDENCE[claim.evidence] ?? EVIDENCE.UNSUPPORTED!)[1]}>{(EVIDENCE[claim.evidence] ?? EVIDENCE.UNSUPPORTED!)[0]}</Badge><p className="mt-2 text-ink-2">{claim.detail}</p></div>
            {claim.heading && <div className="text-[12.5px] text-ink-3">{'README section: '}{claim.heading}</div>}
            {claim.leanDecls.length > 0 && <div><div className="text-[12.5px] font-semibold text-ink">Lean</div>{claim.leanDecls.map((d: any) => <div key={d.name} className="mt-2"><div className="mono text-[12px] text-ink">{d.name} {d.hasSorry && <span className="text-warn">· sorry</span>}</div><div className="mono text-[11px] text-ink-3">{d.file}</div><Code className="mt-1 max-h-[180px]">{d.signature}</Code></div>)}</div>}
            {claim.links.length > 0 && <div><div className="text-[12.5px] font-semibold text-ink">{'Linked files'}</div>{claim.links.map((l: string) => <a key={l} className="mono block text-[12px] text-accent hover:underline" href={/^https?:/.test(l) ? l : `https://github.com/${snapshot.repo}/blob/${r.commit}/${l}`} target="_blank" rel="noreferrer noopener">{l}</a>)}</div>}
            <div className="mono text-[11px] text-ink-3"><FolderGit2 size={11} className="mr-1 inline" />{snapshot.repo}@{r.commit}</div>
          </div>
        )}
      </Drawer>
      <Drawer open={!!file} onClose={() => setFile(undefined)} title={file?.name ?? ''} width={640}>{file && <Code className="border-0 bg-transparent p-0 text-[12px]">{file.text}</Code>}</Drawer>
    </section>
  );
}
