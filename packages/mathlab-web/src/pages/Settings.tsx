import { useState } from 'react';
import { KeyRound, RefreshCw, ShieldAlert, Terminal } from 'lucide-react';
import { api, useResource } from '../api';
import { Badge, Button, Dot, Panel, Code, cn } from '../ui';

export function Settings() {
  const { data: providers, reload, loading } = useResource<any[]>('/providers');
  const { data: settings, reload: reloadSettings } = useResource<any>('/settings');
  const { data: tools } = useResource<any[]>('/tools');
  const [keyName, setKeyName] = useState('gemini_api_key');
  const [keyValue, setKeyValue] = useState('');
  const [msg, setMsg] = useState<string>();
  const [auth, setAuth] = useState<Record<string, any>>({});

  const saveKey = async () => { try { await api(`/secrets/${keyName}`, { json: { value: keyValue } }); setKeyValue(''); setMsg('Stored in the macOS Keychain.'); reloadSettings(); } catch (e) { setMsg((e as Error).message); } };
  const setRunMode = async (runMode: string) => { await api('/settings', { method: 'PUT', json: { runMode } }); reloadSettings(); };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-4 p-6">
        <header className="flex items-end justify-between">
          <div><h1 className="text-[20px] font-semibold tracking-tight">Settings</h1><p className="mt-0.5 text-[12.5px] text-ink-3">Sign-in always happens in the vendor's own CLI. MathLab never sees or stores subscription credentials.</p></div>
          <Button variant="outline" onClick={() => api('/providers?fresh=1').then(reload)}><RefreshCw size={13} className={cn(loading && 'animate-spin')} /> Re-check providers</Button>
        </header>

        <Panel title="Providers" sub="capabilities are verified at runtime, never assumed">
          <div className="divide-y divide-line">
            {(providers ?? []).map((p) => {
              const caps = p.capabilities ?? {};
              return (
                <div key={p.id} className="grid grid-cols-[200px_minmax(0,1fr)_auto] items-start gap-4 px-3 py-3">
                  <div>
                    <div className="flex items-center gap-2"><Dot tone={p.health?.ok ? 'ok' : caps.automation_policy?.allowed === false ? 'bad' : 'idle'} /><span className="mono text-[12px]">{p.id}</span></div>
                    <div className="mt-1 flex flex-wrap gap-1"><Badge>{caps.vendor}</Badge><Badge tone={caps.billing === 'api' ? 'warn' : 'plain'}>{caps.billing}</Badge>{caps.supports_structured_output && <Badge>structured</Badge>}{caps.supports_resume && <Badge>resume</Badge>}</div>
                  </div>
                  <div className="min-w-0 text-[12px]">
                    <div className="text-ink-2">{p.health?.detail}{p.health?.version && <span className="mono ml-2 text-[10.5px] text-ink-3">{p.health.version}</span>}</div>
                    {caps.available_models?.length > 0 && <div className="mono mt-1.5 flex flex-wrap gap-1 text-[10.5px]">{caps.available_models.slice(0, 10).map((m: any) => <span key={m.id} className="rounded-[4px] border border-line px-1 py-px text-ink-2">{m.id}{m.efforts?.length ? <span className="text-ink-3"> · {m.efforts.at(-1)}</span> : ''}</span>)}</div>}
                    <div className={cn('mt-1.5 flex items-start gap-1.5 text-[11.5px]', caps.automation_policy?.allowed === false ? 'text-bad' : 'text-ink-3')}>{caps.automation_policy?.allowed === false && <ShieldAlert size={12} className="mt-px shrink-0" />}{caps.automation_policy?.note}</div>
                    {auth[p.id] && <Code className="mt-2">{`${auth[p.id].instructions}${auth[p.id].command ? `\n\n$ ${auth[p.id].command}` : ''}`}</Code>}
                  </div>
                  <Button size="sm" variant="outline" onClick={() => api(`/providers/${p.id}/auth`, { method: 'POST' }).then((a) => setAuth({ ...auth, [p.id]: a }))}><Terminal size={12} /> Sign-in help</Button>
                </div>
              );
            })}
          </div>
        </Panel>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Panel title="Default billing mode" bodyClass="p-3">
            <div className="grid grid-cols-3 gap-1 rounded-[8px] border border-line bg-panel-2 p-1">
              {['subscription', 'hybrid', 'api'].map((m) => <button key={m} onClick={() => setRunMode(m)} className={cn('h-[28px] rounded-[6px] text-[12px] capitalize', settings?.runMode === m ? 'bg-panel text-ink shadow-sm' : 'text-ink-3 hover:text-ink-2')}>{m}</button>)}
            </div>
            <p className="mt-2 text-[11.5px] text-ink-3">Subscription mode refuses any paid-API slot. Hybrid mode only uses API billing on slots you explicitly set to API.</p>
          </Panel>
          <Panel title="API keys" sub="stored in the OS credential store" bodyClass="flex flex-col gap-2 p-3">
            <div className="flex gap-2">
              <select className="h-[30px] rounded-[7px] border border-line bg-panel-2 px-2 text-[12px]" value={keyName} onChange={(e) => setKeyName(e.target.value)}>
                <option value="gemini_api_key">Gemini API</option><option value="openai_api_key">OpenAI API</option><option value="meta_api_key">Meta Model API (Muse)</option>
              </select>
              <input type="password" autoComplete="off" className="h-[30px] flex-1 rounded-[7px] border border-line bg-panel-2 px-2 text-[12px] outline-none focus:border-accent" value={keyValue} onChange={(e) => setKeyValue(e.target.value)} placeholder="paste key — never logged or shown again" />
              <Button variant="primary" disabled={!keyValue} onClick={saveKey}><KeyRound size={13} /> Store</Button>
            </div>
            <div className="flex gap-1.5">{settings && Object.entries(settings.secrets ?? {}).map(([k, v]) => <Badge key={k} tone={v ? 'ok' : 'plain'}>{k.replace('_api_key', '')}: {v ? 'present' : 'none'}</Badge>)}</div>
            {msg && <div className="text-[11.5px] text-ink-3">{msg}</div>}
          </Panel>
        </div>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Panel title="Default agent roster" sub="per-research copies are editable at creation">
            <table className="w-full text-[11.5px]"><tbody>
              {(settings?.defaultSlots ?? []).map((s: any) => <tr key={s.slot} className="border-b border-line last:border-0"><td className="mono py-1.5 pl-3 text-ink-2">{s.slot}</td><td className="mono">{s.provider}</td><td className="mono text-ink-2">{s.model ?? '—'}</td><td className="mono text-ink-3">{s.effort ?? ''}</td><td className="pr-3 text-right"><Badge>{s.billing}</Badge></td></tr>)}
            </tbody></table>
          </Panel>
          <Panel title="Tool permissions" sub="the orchestrator invokes tools; models can only request them">
            <table className="w-full text-[11.5px]"><tbody>
              {(tools ?? []).map((t) => <tr key={t.name} className="border-b border-line last:border-0 align-top"><td className="mono py-2 pl-3">{t.name}</td><td className="py-2 text-ink-3">{t.description}</td><td className="py-2 pr-3 text-right"><div className="flex flex-col items-end gap-1">{t.permissions.map((p: string) => <Badge key={p}>{p}</Badge>)}<Badge tone={t.network ? 'warn' : 'ok'}>{t.network ? 'network' : 'no network'}</Badge></div></td></tr>)}
            </tbody></table>
            <p className="px-3 pb-3 text-[11px] text-ink-3">macOS: Seatbelt sandbox — no network, writes only in the job directory, credential directories unreadable.</p>
          </Panel>
        </div>
        <Panel title="Workspace" bodyClass="p-3"><div className="mono text-[11.5px] text-ink-2">{settings?.workspaceRoot}</div></Panel>
      </div>
    </div>
  );
}
