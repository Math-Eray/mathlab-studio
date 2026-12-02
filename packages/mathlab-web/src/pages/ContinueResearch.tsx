/**
 * Continue existing research from a GitHub repository: choose repository + branch → discovered projects →
 * recovery report (what is established, on which evidence, what is open, what failed, what could not be recovered)
 * → pick a direction → continue. Repository claims stay “imported” until MathLab re-verifies them.
 */
import { useEffect, useMemo, useState } from 'react';
import { FileText, FolderGit2, RefreshCw } from 'lucide-react';
import { api, fmtTime, useResource } from '../api';
import { Badge, Button, Code, Drawer, Empty, Entry, PageHeader, StatStrip, Tabs, Tex, cn, fieldClass, type Tone } from '../ui';
import { L } from '../progress';
import { go } from '../App';

const STATUS: Record<string, [string, string, Tone]> = { PROVED: ['已证明', 'Proved', 'ok'], PARTIAL: ['部分结果', 'Partial', 'warn'], CONDITIONAL: ['有条件', 'Conditional', 'warn'], OPEN: ['开放', 'Open', 'idle'], REFUTED: ['已证伪', 'Refuted', 'bad'], SUBMITTED: ['已投稿', 'Submitted', 'ok'], UNKNOWN: ['未知', 'Unknown', 'idle'] };
const EVIDENCE: Record<string, [string, string, Tone]> = {
  LEAN_REBUILT: ['本机 Lean 已重建', 'Rebuilt in Lean here', 'ok'], LEAN_FOUND_NOT_REBUILT: ['Lean 存在，未重建', 'Lean present, not rebuilt', 'run'], LEAN_HAS_SORRY: ['Lean 里有 sorry', 'sorry in Lean', 'warn'],
  LEAN_MISSING: ['找不到引用的 Lean', 'Cited Lean not found', 'bad'], LEAN_AXIOM: ['非标准公理', 'Non-standard axioms', 'bad'], NOT_REPRODUCED: ['计算未复现', 'Computation not reproduced', 'idle'],
  PAPER_ONLY: ['只有书面证明', 'Written proof only', 'idle'], LITERATURE: ['文献结论', 'Literature', 'idle'], CONDITIONAL: ['有条件', 'Conditional', 'warn'], UNSUPPORTED: ['无证据', 'No evidence', 'idle'],
};
const MODE: Record<string, [string, string]> = { 'local-checkpoint': ['精确续接（本机已有这项研究）', 'Exact continuation (study exists here)'], 'bundle-checkpoint': ['从记忆包恢复（证据需重新验证）', 'From a memory bundle (evidence re-verified)'], reconstruct: ['从仓库重建（不是旧会话的续接）', 'Reconstructed from the repository (not an old session)'] };
const KIND: Record<string, [string, string]> = { subproblem: ['开放子问题', 'Open subproblem'], overall: ['整体猜想', 'Overall conjecture'], 'improve-theorem': ['改进证明', 'Improve a proof'], generalize: ['推广', 'Generalize'], 'lean-completion': ['补全 Lean', 'Complete Lean'], certificates: ['加强计算证书', 'Strengthen certificates'], 'related-open': ['相关开放问题', 'Related open problem'] };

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
        <button onClick={() => go('new')} className="text-[12.5px] text-ink-3 hover:text-ink">← {L('新建研究', 'New research')}</button>
        <PageHeader className="mt-3" title={L('继续已有研究', 'Continue existing research')}>
          {L('MathLab 只读仓库：解析 README、项目目录、Lean、论文、脚本和证书，每个文件记下提交号和哈希。仓库里写“已证明”的结果在本机重新验证之前，都按“导入的未验证结论”处理。', 'MathLab only reads the repository: README, project folders, Lean, papers, scripts and certificates, each recorded with its commit and hash. Results the repository calls proved stay “imported, unverified” until re-verified here.')}
        </PageHeader>

        <section className="mt-8 flex flex-wrap items-end gap-3">
          <label className="flex min-w-[260px] flex-1 flex-col gap-1.5">
            <span className="text-[12.5px] text-ink-2">{L('仓库', 'Repository')}</span>
            <input list="repo-list" className={fieldClass} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" />
            <datalist id="repo-list">{(repos?.repos ?? []).map((r) => <option key={r.repo} value={r.repo}>{r.private ? L('私有', 'private') : ''}</option>)}</datalist>
          </label>
          {scan && (
            <label className="flex w-[200px] flex-col gap-1.5">
              <span className="text-[12.5px] text-ink-2">{L('分支', 'Branch')}</span>
              <select className={fieldClass} value={branch} onChange={(e) => { setBranch(e.target.value); void read(e.target.value); }}>
                {scan.branches.map((b: string) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
          )}
          <Button variant="primary" disabled={!/^[\w.-]+\/[\w.-]+$/.test(repo.trim()) || busy === 'scan'} onClick={() => void read(branch)}>
            <RefreshCw size={14} className={cn(busy === 'scan' && 'animate-spin')} />{scan ? L('重新读取', 'Read again') : L('读取仓库', 'Read repository')}
          </Button>
        </section>
        {repoErr && <p className="mt-2 text-[12.5px] text-ink-3">{L('列不出可访问的仓库（', 'Could not list repositories (')}{repoErr}{L('）；仍然可以手动输入。', '); you can still type one.')}</p>}
        {err && <p className="mt-3 rounded-[10px] border border-bad/30 px-3 py-2 text-[13px] text-bad">{err}</p>}
        {scan && <p className="mono mt-3 text-[12px] text-ink-3">{scan.snapshot.repo} @ {scan.snapshot.commit.slice(0, 12)} · {scan.snapshot.branch} · {fmtTime(scan.snapshot.commitDate)}{scan.snapshot.offline ? L(' · 离线：使用上次的副本', ' · offline: last copy') : ''}</p>}

        {scan && (
          <section className="mt-6">
            <h2 className="display text-[26px] text-ink">{L(`项目（${scan.projects.length}）`, `Projects (${scan.projects.length})`)}</h2>
            {!scan.projects.length && <Empty title={L('没有识别出研究项目', 'No research projects recognised')}>{L('MathLab 会查找 README 概览表、results/ 下的项目目录和文件名里的 OEIS 编号。', 'MathLab looks for a README overview table, project folders under results/, and OEIS ids in file names.')}</Empty>}
            <div className="mt-3 overflow-hidden rounded-[14px] border border-line bg-panel">
              {scan.projects.map((p: any, i: number) => {
                const st = STATUS[p.status] ?? STATUS.UNKNOWN!;
                return (
                  <div key={p.key} className={cn(i > 0 && 'border-t border-line')}>
                    <Entry active={sel === p.key} onClick={() => void recover(p.key)} left={<div className="flex flex-col items-start gap-2"><span className="mono text-[12.5px] text-ink">{p.id}</span><Badge tone={p.status === 'PROVED' ? 'plain' : st[2]} className={p.status === 'PROVED' ? 'text-gold' : ''}>{L(st[0], st[1])}</Badge></div>}>
                      <div className="text-[15.5px] font-semibold leading-snug text-ink"><Tex>{p.title}</Tex></div>
                      {p.conjecture && <div className="mt-1 line-clamp-2 text-[13.5px] text-ink-2"><Tex>{p.conjecture}</Tex></div>}
                      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-3">
                        <span>{p.domain}</span><span>{L(`${p.results.length} 项结果`, `${p.results.length} results`)}</span><span>{L(`${p.open.length} 项开放`, `${p.open.length} open`)}</span>
                        <span>Lean {p.leanFiles.length}</span><span>{L(`论文 ${p.papers.length}`, `${p.papers.length} papers`)}</span>{p.lastUpdate && <span>{L('更新于 ', 'updated ')}{fmtTime(p.lastUpdate)}</span>}
                      </div>
                      <div className="mt-2 text-[12.5px] text-ink-2">{L(MODE[p.recovery.mode]![0], MODE[p.recovery.mode]![1])}</div>
                      {p.existing && <div className="mt-2 text-[12.5px] text-warn">{L('已经有对应的研究：', 'Already continued as: ')}<a className="underline" href={`#/r/${p.existing.researchId}`} onClick={(e) => e.stopPropagation()}>{p.existing.title}</a></div>}
                    </Entry>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {busy === 'recover' && <p className="mt-6 text-[13px] text-ink-3">{L('正在读取项目文件并生成恢复报告…', 'Reading the project files and writing the recovery report…')}</p>}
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
      if (res.duplicateOf) setMsg({ tone: 'warn', text: L(`这个项目已经在 MathLab 里继续过：${res.duplicateOf.title}`, `This project was already continued: ${res.duplicateOf.title}`), dup: res.duplicateOf });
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
        <Badge tone={e[2]} className="mt-0.5 shrink-0">{L(e[0], e[1])}</Badge>
      </button>
    );
  };

  return (
    <section id="recovery-report" className="mt-12 scroll-mt-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-t border-line pt-8">
        <div className="min-w-0">
          <h2 className="display text-[32px] leading-tight text-ink"><Tex>{project.title}</Tex></h2>
          <p className="mt-1 text-[13.5px] text-ink-2">{L(MODE[r.mode]![0], MODE[r.mode]![1])} · <span className="mono text-[12px]">{snapshot.repo}@{r.commit.slice(0, 12)}</span></p>
        </div>
        <div className="flex flex-wrap gap-2">
          {['IMPORT_REPORT.md', 'RESEARCH_SUMMARY.md', 'RESEARCH_PLAN.md'].map((f) => <Button key={f} size="sm" variant="ghost" onClick={() => void openFile(f)}><FileText size={13} />{f.replace('.md', '')}</Button>)}
        </div>
      </div>
      <StatStrip className="mt-5" items={[
        { label: L('本机已验证', 'Verified here'), value: r.verified.length, tone: r.verified.length ? 'ok' : undefined, hint: L('Lean 在本机重建通过', 'Lean rebuilt on this machine') },
        { label: L('导入、未验证', 'Imported, unverified'), value: r.unverified.length, hint: L('仓库自述，待验证', 'The repository’s claims') },
        { label: L('有条件', 'Conditional'), value: r.conditional.length },
        { label: L('开放问题', 'Open'), value: r.open.length, tone: r.open.length ? 'warn' : undefined },
      ]} />
      <Tabs className="mt-6 border-b border-line" value={tab} onChange={setTab} tabs={[
        { id: 'plan', label: L('下一步', 'Next step'), count: r.plan.length }, { id: 'results', label: L('已有结果', 'Results'), count: established.length }, { id: 'open', label: L('开放问题', 'Open'), count: r.open.length },
        { id: 'failed', label: L('失败路线', 'Failed approaches'), count: r.failed.length }, { id: 'gaps', label: L('无法恢复', 'Not recoverable'), count: r.unrecoverable.length }, { id: 'files', label: L('文件', 'Files'), count: r.artifacts.length },
      ]} />

      {tab === 'plan' && (
        <div className="mt-5 grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="overflow-hidden rounded-[14px] border border-line bg-panel">
            {r.plan.length === 0 && <Empty title={L('没有可选方向', 'No directions found')} />}
            {r.plan.map((o: any, i: number) => (
              <label key={o.id} className={cn('flex min-w-0 cursor-pointer gap-4 px-5 py-4 transition-colors hover:bg-panel-2/60', i > 0 && 'border-t border-line', opt === o.id && 'bg-accent-soft/50')}>
                <input type="radio" name="opt" className="mt-1.5 accent-[var(--ink)]" checked={opt === o.id} onChange={() => setOpt(o.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-[12px] text-ink-3">{L(KIND[o.kind]?.[0] ?? o.kind, KIND[o.kind]?.[1] ?? o.kind)}</span>{o.id === r.recommended && <span className="text-[12px] font-medium text-accent">{L('推荐', 'Recommended')}</span>}<span className="mono ml-auto text-[11px] text-ink-3">{o.score.toFixed(2)}</span></span>
                  <span className="mt-1 block overflow-hidden text-[14.5px] leading-snug text-ink [overflow-wrap:anywhere]"><Tex>{o.title}</Tex></span>
                  <span className="mt-1 block text-[12.5px] text-ink-2">{o.rationale}</span>
                </span>
              </label>
            ))}
          </div>
          <aside className="flex flex-col gap-4">
            <div className="rounded-[14px] border border-line bg-panel p-4">
              <div className="text-[13px] font-semibold text-ink">{L('研究模式', 'Mode')}</div>
              <div className="mt-2 grid grid-cols-2 gap-1 rounded-[10px] border border-line bg-panel-2 p-1">
                {(['exploratory', 'strict-formal'] as const).map((m) => <button key={m} onClick={() => setMode(m)} className={cn('h-[30px] rounded-[8px] text-[12.5px]', mode === m ? 'bg-panel font-medium text-ink shadow-sm' : 'text-ink-3')}>{m === 'exploratory' ? L('探索', 'Exploratory') : L('严格形式化', 'Strict formal')}</button>)}
              </div>
              <Button variant="primary" className="mt-4 w-full" disabled={busy || !opt} onClick={() => void go2(false)}>{r.mode === 'local-checkpoint' ? L('继续这项研究', 'Continue this study') : L('从这里继续研究', 'Continue from here')}</Button>
              <p className="mt-2 text-[12px] leading-relaxed text-ink-3">{L('会新建一项研究：已导入的结论作为“未验证”放进研究图，失败路线和文献一起带上；新结果按你的 GitHub 同步设置写回同一个项目。', 'Creates a study: imported claims enter the research graph as unverified, with failed approaches and references; new results go back to the same project under your GitHub sync policy.')}</p>
              {msg && <div className={cn('mt-3 text-[12.5px]', msg.tone === 'bad' ? 'text-bad' : 'text-warn')}>{msg.text}{msg.dup && <div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={() => go(`r/${msg.dup.researchId}`)}>{L('打开已有研究', 'Open it')}</Button><Button size="sm" variant="ghost" onClick={() => void go2(true)}>{L('仍然新建', 'Start anyway')}</Button></div>}</div>}
            </div>
            <div className="rounded-[14px] border border-line bg-panel p-4">
              <div className="text-[13px] font-semibold text-ink">{L('在本机重建 Lean', 'Rebuild Lean here')}</div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{r.lean.rebuildDetail}</p>
              <p className="mt-1 text-[12px] text-ink-3">{L(`${r.lean.files.length} 个文件，${r.lean.sorryCount} 处 sorry，自定义公理：${r.lean.customAxioms.join('、') || '无'}`, `${r.lean.files.length} files, ${r.lean.sorryCount} sorry, custom axioms: ${r.lean.customAxioms.join(', ') || 'none'}`)}</p>
              <Button size="sm" variant="outline" className="mt-3" disabled={rebuild?.state === 'running' || !r.lean.files.length} onClick={() => void api('/recovery/rebuild', { json: { repo: snapshot.repo, branch: snapshot.branch, projectKey: project.key } }).then(reloadRebuild)}>
                {rebuild?.state === 'running' ? <span className="breathe">{L('重建中…', 'Rebuilding…')}</span> : L('在沙箱里重建（下载数 GB）', 'Rebuild in the sandbox (several GB)')}
              </Button>
              {rebuild && rebuild.state !== 'idle' && rebuild.state !== 'running' && <p className={cn('mt-2 text-[12px]', rebuild.state === 'done' ? 'text-ok' : 'text-bad')}>{rebuild.detail}{rebuild.state === 'done' && L('（重新生成报告以更新证据）', ' (re-open the project to refresh the evidence)')}</p>}
            </div>
          </aside>
        </div>
      )}
      {tab === 'results' && <div className="mt-5 overflow-hidden rounded-[14px] border border-line bg-panel dashed-rule">{established.length ? established.map(claimRow) : <Empty title={L('仓库里没有记录结果', 'No results recorded')} />}</div>}
      {tab === 'open' && <div className="mt-5 overflow-hidden rounded-[14px] border border-line bg-panel dashed-rule">{r.open.length ? r.open.map(claimRow) : <Empty title={L('没有记录开放问题', 'No open problems recorded')} />}</div>}
      {tab === 'failed' && (
        <div className="mt-5 rounded-[14px] border border-line bg-panel px-5 py-2">
          {r.failed.length ? r.failed.map((f: any, i: number) => <div key={i} className={cn('py-3', i > 0 && 'border-t border-dashed border-line-strong')}><div className="text-[13.5px] font-medium text-ink"><Tex>{f.title}</Tex></div>{f.excerpt && <div className="mt-0.5 text-[13px] text-ink-2"><Tex>{f.excerpt}</Tex></div>}<div className="mono mt-1 text-[11px] text-ink-3">{f.path}</div></div>) : <Empty title={L('项目文件里没有写下失败路线', 'No failed approaches written down')} />}
          {r.counterexamples.length > 0 && <div className="border-t border-line py-3"><div className="text-[13px] font-semibold text-ink">{L('提到的反例', 'Counterexamples mentioned')}</div>{r.counterexamples.slice(0, 8).map((c: any, i: number) => <div key={i} className="mt-1 text-[12.5px] text-ink-2"><Tex>{c.text}</Tex> <span className="mono text-[11px] text-ink-3">{c.path}</span></div>)}</div>}
        </div>
      )}
      {tab === 'gaps' && <ul className="mt-5 flex flex-col gap-2">{r.unrecoverable.map((u: string, i: number) => <li key={i} className="rounded-[12px] border border-line bg-panel px-4 py-3 text-[13.5px] text-ink-2">{u}</li>)}</ul>}
      {tab === 'files' && (
        <div className="mt-5 overflow-x-auto rounded-[14px] border border-line bg-panel">
          <table className="w-full text-[12.5px]"><thead className="text-left text-ink-3"><tr><th className="px-5 py-2.5 font-normal">{L('路径', 'Path')}</th><th className="font-normal">{L('类型', 'Kind')}</th><th className="pr-5 font-normal">SHA-256</th></tr></thead>
            <tbody>{r.artifacts.map((a: any) => <tr key={a.path} className="border-t border-line"><td className="px-5 py-2"><a className="hover:underline" href={`https://github.com/${snapshot.repo}/blob/${r.commit}/${a.path}`} target="_blank" rel="noreferrer noopener">{a.path}</a></td><td className="text-ink-2">{a.kind}</td><td className="mono pr-5 text-[11px] text-ink-3">{a.sha256.slice(0, 16)}…</td></tr>)}</tbody></table>
        </div>
      )}

      <Drawer open={!!claim} onClose={() => setClaim(undefined)} title={L('证据', 'Evidence')}>
        {claim && (
          <div className="flex flex-col gap-4 text-[13.5px]">
            <div className="leading-relaxed text-ink"><Tex>{claim.statement}</Tex></div>
            <div><Badge tone={(EVIDENCE[claim.evidence] ?? EVIDENCE.UNSUPPORTED!)[2]}>{L((EVIDENCE[claim.evidence] ?? EVIDENCE.UNSUPPORTED!)[0], (EVIDENCE[claim.evidence] ?? EVIDENCE.UNSUPPORTED!)[1])}</Badge><p className="mt-2 text-ink-2">{claim.detail}</p></div>
            {claim.heading && <div className="text-[12.5px] text-ink-3">{L('README 小节：', 'README section: ')}{claim.heading}</div>}
            {claim.leanDecls.length > 0 && <div><div className="text-[12.5px] font-semibold text-ink">Lean</div>{claim.leanDecls.map((d: any) => <div key={d.name} className="mt-2"><div className="mono text-[12px] text-ink">{d.name} {d.hasSorry && <span className="text-warn">· sorry</span>}</div><div className="mono text-[11px] text-ink-3">{d.file}</div><Code className="mt-1 max-h-[180px]">{d.signature}</Code></div>)}</div>}
            {claim.links.length > 0 && <div><div className="text-[12.5px] font-semibold text-ink">{L('链接的文件', 'Linked files')}</div>{claim.links.map((l: string) => <a key={l} className="mono block text-[12px] text-accent hover:underline" href={/^https?:/.test(l) ? l : `https://github.com/${snapshot.repo}/blob/${r.commit}/${l}`} target="_blank" rel="noreferrer noopener">{l}</a>)}</div>}
            <div className="mono text-[11px] text-ink-3"><FolderGit2 size={11} className="mr-1 inline" />{snapshot.repo}@{r.commit}</div>
          </div>
        )}
      </Drawer>
      <Drawer open={!!file} onClose={() => setFile(undefined)} title={file?.name ?? ''} width={640}>{file && <Code className="border-0 bg-transparent p-0 text-[12px]">{file.text}</Code>}</Drawer>
    </section>
  );
}
