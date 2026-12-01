import { useState } from 'react';
import { KeyRound, Mail, RefreshCw, ShieldAlert, Terminal } from 'lucide-react';
import { api, useResource } from '../api';
import { Badge, Button, Dot, Panel, Code, cn } from '../ui';
import { RosterEditor, type Slot } from '../components/RosterEditor';
import { L } from '../progress';
import { t, stateLabel, getLang } from '../i18n';

export function Settings() {
  const { data: providers, reload, loading } = useResource<any[]>('/providers');
  const { data: settings, reload: reloadSettings } = useResource<any>('/settings');
  const { data: tools } = useResource<any[]>('/tools');
  const [keyName, setKeyName] = useState('gemini_api_key');
  const [keyValue, setKeyValue] = useState('');
  const [msg, setMsg] = useState<string>();
  const [auth, setAuth] = useState<Record<string, any>>({});

  const saveKey = async () => { try { await api(`/secrets/${keyName}`, { json: { value: keyValue } }); setKeyValue(''); setMsg(t('Stored in the macOS Keychain.')); reloadSettings(); } catch (e) { setMsg((e as Error).message); } };
  const setRunMode = async (runMode: string) => { await api('/settings', { method: 'PUT', json: { runMode } }); reloadSettings(); };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-4 p-6">
        <header className="flex items-end justify-between">
          <div><h1 className="text-[20px] font-semibold tracking-tight">{t('Settings')}</h1><p className="mt-0.5 text-[12.5px] text-ink-3">{t('Sign-in always happens in the vendor\'s own CLI. MathLab never sees or stores subscription credentials.')}</p></div>
          <Button variant="outline" onClick={() => api('/providers?fresh=1').then(reload)}><RefreshCw size={13} className={cn(loading && 'animate-spin')} /> {t('Re-check providers')}</Button>
        </header>

        <Panel title={t('Providers')} sub={t('capabilities are verified at runtime, never assumed')}>
          <div className="divide-y divide-line">
            {(providers ?? []).map((p) => {
              const caps = p.capabilities ?? {};
              return (
                <div key={p.id} className="grid grid-cols-[200px_minmax(0,1fr)_auto] items-start gap-4 px-3 py-3">
                  <div>
                    <div className="flex items-center gap-2"><Dot tone={p.health?.ok ? 'ok' : caps.automation_policy?.allowed === false ? 'bad' : 'idle'} /><span className="mono text-[12px]">{p.id}</span></div>
                    <div className="mt-1 flex flex-wrap gap-1"><Badge>{caps.vendor}</Badge><Badge tone={caps.billing === 'api' ? 'warn' : 'plain'}>{t(caps.billing)}</Badge>{caps.supports_structured_output && <Badge>{t('structured')}</Badge>}{caps.supports_resume && <Badge>{t('resume')}</Badge>}</div>
                  </div>
                  <div className="min-w-0 text-[12px]">
                    <div className="text-ink-2">{p.health?.detail}{p.health?.version && <span className="mono ml-2 text-[10.5px] text-ink-3">{p.health.version}</span>}</div>
                    {caps.available_models?.length > 0 && <div className="mono mt-1.5 flex flex-wrap gap-1 text-[10.5px]">{caps.available_models.slice(0, 10).map((m: any) => <span key={m.id} className="rounded-[4px] border border-line px-1 py-px text-ink-2">{m.id}{m.efforts?.length ? <span className="text-ink-3"> · {m.efforts.at(-1)}</span> : ''}</span>)}</div>}
                    <div className={cn('mt-1.5 flex items-start gap-1.5 text-[11.5px]', caps.automation_policy?.allowed === false ? 'text-bad' : 'text-ink-3')}>{caps.automation_policy?.allowed === false && <ShieldAlert size={12} className="mt-px shrink-0" />}{caps.automation_policy?.note}</div>
                    {auth[p.id] && <Code className="mt-2">{`${auth[p.id].instructions}${auth[p.id].command ? `\n\n$ ${auth[p.id].command}` : ''}`}</Code>}
                  </div>
                  <Button size="sm" variant="outline" onClick={() => api(`/providers/${p.id}/auth`, { method: 'POST' }).then((a) => setAuth({ ...auth, [p.id]: a }))}><Terminal size={12} /> {t('Sign-in help')}</Button>
                </div>
              );
            })}
          </div>
        </Panel>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <AntigravityPanel settings={settings} onChange={() => { reloadSettings(); api('/providers?fresh=1').then(reload); }} />
          <MuseEmailPanel settings={settings} onChange={reloadSettings} />
        </div>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Panel title={t('Default billing mode')} bodyClass="p-3">
            <div className="grid grid-cols-3 gap-1 rounded-[8px] border border-line bg-panel-2 p-1">
              {['subscription', 'hybrid', 'api'].map((m) => <button key={m} onClick={() => setRunMode(m)} className={cn('h-[28px] rounded-[6px] text-[12px] ', settings?.runMode === m ? 'bg-panel text-ink shadow-sm' : 'text-ink-3 hover:text-ink-2')}>{t(m)}</button>)}
            </div>
            <p className="mt-2 text-[11.5px] text-ink-3">{t('Subscription mode refuses any paid-API slot. Hybrid mode only uses API billing on slots you explicitly set to API.')}</p>
          </Panel>
          <Panel title={t('API keys')} sub={t('stored in the OS credential store')} bodyClass="flex flex-col gap-2 p-3">
            <div className="flex gap-2">
              <select className="h-[30px] rounded-[7px] border border-line bg-panel-2 px-2 text-[12px]" value={keyName} onChange={(e) => setKeyName(e.target.value)}>
                <option value="gemini_api_key">{t('Gemini API')}</option><option value="openai_api_key">{t('OpenAI API')}</option><option value="meta_api_key">{t('Meta Model API (Muse)')}</option>
              </select>
              <input type="password" autoComplete="off" className="h-[30px] flex-1 rounded-[7px] border border-line bg-panel-2 px-2 text-[12px] outline-none focus:border-accent" value={keyValue} onChange={(e) => setKeyValue(e.target.value)} placeholder={t('paste key — never logged or shown again')} />
              <Button variant="primary" disabled={!keyValue} onClick={saveKey}><KeyRound size={13} /> {t('Store')}</Button>
            </div>
            <div className="flex gap-1.5">{settings && Object.entries(settings.secrets ?? {}).map(([k, v]) => <Badge key={k} tone={v ? 'ok' : 'plain'}>{k.replace('_api_key', '')}: {v ? t('present') : t('none')}</Badge>)}</div>
            {msg && <div className="text-[11.5px] text-ink-3">{msg}</div>}
          </Panel>
        </div>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <DefaultRoster settings={settings} onSaved={reloadSettings} />
          <Panel title={t('Tool permissions')} sub={t('the orchestrator invokes tools; models can only request them')}>
            <table className="w-full text-[11.5px]"><tbody>
              {(tools ?? []).map((tl) => <tr key={tl.name} className="border-b border-line last:border-0 align-top"><td className="mono py-2 pl-3">{tl.name}</td><td className="py-2 text-ink-3">{tl.description}</td><td className="py-2 pr-3 text-right"><div className="flex flex-col items-end gap-1">{tl.permissions.map((p: string) => <Badge key={p}>{p}</Badge>)}<Badge tone={tl.network ? 'warn' : 'ok'}>{tl.network ? t('network') : t('no network')}</Badge></div></td></tr>)}
            </tbody></table>
            <p className="px-3 pb-3 text-[11px] text-ink-3">{t('macOS: Seatbelt sandbox — no network, writes only in the job directory, credential directories unreadable.')}</p>
          </Panel>
        </div>
        <Panel title={t('Workspace')} bodyClass="p-3"><div className="mono text-[11.5px] text-ink-2">{settings?.workspaceRoot}</div></Panel>
      </div>
    </div>
  );
}

function AntigravityPanel({ settings, onChange }: { settings: any; onChange: () => void }) {
  const [agree, setAgree] = useState(false);
  const ack = settings?.antigravityPolicyAcknowledgedAt;
  return (
    <Panel title={<span className="flex items-center gap-1.5"><ShieldAlert size={13} className={ack ? 'text-warn' : 'text-bad'} /> {t('Gemini via Antigravity CLI (agy)')}</span>} sub={ack ? t('risk accepted {d}', { d: new Date(ack).toLocaleString() }) : t('off')} bodyClass="flex flex-col gap-2 p-3 text-[12px]">
      {getLang() === 'zh' ? (<>
        <p className="text-ink-2">Google 的 Antigravity FAQ 写明：无头模式的 <span className="mono">agy</span> 是给你自己的脚本和 CI 用的，把它包进第三方应用里在<b>个人订阅下不受支持</b>，这样使用可能导致账号被停用。只有你接受这个风险后，MathLab 才会调用它。</p>
        <p className="text-[11.5px] text-ink-3">已知限制：agy 每次都会注入你的全局 <span className="mono">~/.gemini/AGENTS.md</span>（ctxport 个人档案）。MathLab 会要求模型忽略它；想要干净的上下文，可以在 ctxport 里去掉 antigravity 目标。</p>
      </>) : (<>
        <p className="text-ink-2">Google's Antigravity FAQ says headless <span className="mono">agy</span> is for your own scripts and CI, and that wrapping it inside third-party applications is <b>not supported on consumer plans</b>; using it this way can lead to account suspension. MathLab only runs it after you accept this risk.</p>
        <p className="text-[11.5px] text-ink-3">Known limitation: agy always injects your global <span className="mono">~/.gemini/AGENTS.md</span> (your ctxport profile). MathLab tells the model to ignore it; exclude the antigravity target in ctxport for clean contexts.</p>
      </>)}
      {ack ? <Button variant="outline" size="sm" className="self-start" onClick={() => api('/antigravity/acknowledge', { json: { accept: false } }).then(onChange)}>{t('Revoke and disable agy')}</Button>
        : <div className="flex items-center gap-2"><label className="flex items-center gap-1.5 text-[12px]"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> {t('I understand and accept the account risk')}</label><Button size="sm" variant="primary" disabled={!agree} onClick={() => api('/antigravity/acknowledge', { json: { accept: true } }).then(onChange)}>{t('Enable agy')}</Button></div>}
    </Panel>
  );
}

function MuseEmailPanel({ settings, onChange }: { settings: any; onChange: () => void }) {
  const cur = settings?.museEmail ?? { enabled: false, museAddress: '', userAddress: '', transport: 'gmail' };
  const [form, setForm] = useState<any>(null);
  const f = form ?? cur;
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<string>();
  const save = async (next = f) => { await api('/settings', { method: 'PUT', json: { museEmail: next } }); setForm(null); onChange(); };
  const input = 'h-[28px] rounded-[7px] border border-line bg-panel-2 px-2 text-[12px] outline-none focus:border-accent';
  return (
    <Panel title={<span className="flex items-center gap-1.5"><Mail size={13} /> {t('Muse by email')}</span>} sub={cur.enabled ? t('on') : t('off — manual handoff')} bodyClass="flex flex-col gap-2 p-3 text-[12px]">
      {getLang() === 'zh'
        ? <p className="text-ink-3 text-[11.5px]">MathLab 会把每次文献检索和原创性审核请求<b>从你的邮箱</b>发到你的 Muse 专属 <span className="mono">@muse.ai</span> 地址，并自动导入它的回信。请先在 Muse 里验证你的邮箱，它才会把你的邮件当作指令。</p>
        : <p className="text-ink-3 text-[11.5px]">MathLab emails each literature / novelty request <b>from your address</b> to your Muse's <span className="mono">@muse.ai</span> address and imports its reply automatically. Verify your address with Muse first so it treats your mail as instructions.</p>}
      <div className="grid grid-cols-[120px_1fr] items-center gap-2">
        <span className="text-ink-3">{t('Muse address')}</span><input className={input} placeholder="yourmuse@muse.ai" value={f.museAddress} onChange={(e) => setForm({ ...f, museAddress: e.target.value })} />
        <span className="text-ink-3">{t('Your address')}</span><input className={input} placeholder="you@gmail.com" value={f.userAddress} onChange={(e) => setForm({ ...f, userAddress: e.target.value })} />
        <span className="text-ink-3">{t('Send / read via')}</span>
        <select className={input} value={f.transport} onChange={(e) => setForm({ ...f, transport: e.target.value })}><option value="gmail">{t('Gmail (IMAP/SMTP, app password)')}</option><option value="mail-app">{t('macOS Mail.app (no password)')}</option></select>
        {f.transport === 'gmail' && <><span className="text-ink-3">{t('App password')}</span><div className="flex gap-1.5"><input type="password" autoComplete="off" className={cn(input, 'flex-1')} placeholder={settings?.secrets?.email_app_password ? t('stored in Keychain — paste to replace') : 'myaccount.google.com/apppasswords'} value={pw} onChange={(e) => setPw(e.target.value)} /><Button size="sm" variant="outline" disabled={!pw} onClick={() => api('/secrets/email_app_password', { json: { value: pw } }).then(() => { setPw(''); setMsg(t('App password stored in the Keychain.')); onChange(); })}>{t('Store')}</Button></div></>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!f.enabled} onChange={(e) => setForm({ ...f, enabled: e.target.checked })} /> {t('Send requests to Muse automatically')}</label>
        <Button size="sm" variant="primary" onClick={() => save()}>{t('Save')}</Button>
        <Button size="sm" variant="outline" onClick={() => api('/muse-email/check', { method: 'POST' }).then((r: any) => setMsg(`${r.ok ? t('OK') : t('Failed')} — ${r.detail}`))}>{t('Test connection')}</Button>
        <Button size="sm" onClick={() => api('/muse-email/poll', { method: 'POST' }).then((r: any) => setMsg(t('Checked inbox: {n} reply(ies) imported', { n: r.filter((x: any) => x.imported).length })))}>{t('Check inbox now')}</Button>
      </div>
      {msg && <div className="text-[11.5px] text-ink-3">{msg}</div>}
    </Panel>
  );
}

const FINAL_CHOICES: Array<{ key: string; slots: string[]; zh: string; en: string }> = [
  { key: 'claude', slots: ['final:claude'], zh: '只用 Claude', en: 'Claude only' },
  { key: 'claude+muse', slots: ['final:claude', 'final:muse'], zh: 'Claude + Muse（都要通过）', en: 'Claude + Muse (both must pass)' },
  { key: 'triple', slots: ['final:gpt', 'final:gemini', 'final:claude'], zh: '三方：GPT + Gemini + Claude（都要通过）', en: 'GPT + Gemini + Claude (all must pass)' },
];

function DefaultRoster({ settings, onSaved }: { settings: any; onSaved: () => void }) {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [strategy, setStrategy] = useState<'parallel' | 'escalate' | null>(null);
  const [finals, setFinals] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<string>();
  const cur: Slot[] = slots ?? settings?.defaultSlots ?? [];
  const curStrategy = strategy ?? settings?.solverStrategy ?? 'escalate';
  const curFinals: string[] = finals ?? settings?.finalReviewers ?? ['final:claude'];
  const finalKey = FINAL_CHOICES.find((c) => c.slots.join() === curFinals.join())?.key ?? 'claude';
  const dirty = !!slots || !!strategy || !!finals;
  const field = 'h-[32px] rounded-[8px] border border-line bg-panel px-2 text-[12.5px] text-ink outline-none focus:border-accent';
  return (
    <Panel title={L('默认分工与推理程度', 'Default roles and reasoning level')} sub={L('新建研究时会用这里的设置', 'Used for new studies')} actions={<Button size="sm" variant="primary" disabled={!dirty} onClick={async () => { await api('/settings', { method: 'PUT', json: { defaultSlots: cur, solverStrategy: curStrategy, finalReviewers: curFinals } }); setSlots(null); setStrategy(null); setFinals(null); setMsg(L('已保存', 'Saved')); onSaved(); }}>{L('保存', 'Save')}</Button>}>
      <div className="grid grid-cols-1 gap-2 border-b border-line px-4 py-3 sm:grid-cols-2">
        <label className="text-[12.5px] text-ink-2">{L('求证方式', 'Proving')}
          <select aria-label={L('求证方式', 'Proving')} className={`${field} mt-1 w-full`} value={curStrategy} onChange={(e) => setStrategy(e.target.value as 'parallel' | 'escalate')}>
            <option value="escalate">{L('一次只用一个模型，卡壳时换下一个', 'One model at a time; switch when stuck')}</option>
            <option value="parallel">{L('所有求证模型同时独立求证', 'All provers in parallel')}</option>
          </select>
        </label>
        <label className="text-[12.5px] text-ink-2">{L('终审', 'Final review')}
          <select aria-label={L('终审', 'Final review')} className={`${field} mt-1 w-full`} value={finalKey} onChange={(e) => setFinals(FINAL_CHOICES.find((c) => c.key === e.target.value)!.slots)}>
            {FINAL_CHOICES.map((c) => <option key={c.key} value={c.key}>{L(c.zh, c.en)}</option>)}
          </select>
        </label>
        <p className="text-[11.5px] text-ink-3 sm:col-span-2">{L('“卡壳”指这一轮没有可用的证明，或证明修了几次仍未通过审稿；额度用完、登录失效不会触发切换。终审不投票：选中的终审都要通过；结果包里会写明用了哪种终审。', '“Stuck” = no usable proof this round, or the proof still fails review after several repairs; usage limits or sign-in problems never switch models. Final review is not a vote: every selected reviewer must pass, and the package states which policy was used.')}</p>
      </div>
      <RosterEditor slots={cur} onChange={setSlots} policy={{ solverStrategy: curStrategy, finalReviewers: curFinals }} />
      {msg && <p className="px-4 pb-3 text-[12px] text-ok">{msg}</p>}
    </Panel>
  );
}
