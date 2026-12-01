import { useEffect, useState } from 'react';
import { FlaskConical, LayoutGrid, Plus, Settings as Cog, Sun, Moon, Sigma } from 'lucide-react';
import { useResource, toneOf } from './api';
import { cn, Dot } from './ui';
import { Overview } from './pages/Overview';
import { NewResearch } from './pages/NewResearch';
import { Research } from './pages/Research';
import { Settings } from './pages/Settings';
import { t, stateLabel, getLang, setLang, type Lang } from './i18n';

function useHash(): string[] {
  const [h, setH] = useState(() => location.hash.replace(/^#\/?/, ''));
  useEffect(() => { const f = () => setH(location.hash.replace(/^#\/?/, '')); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h.split('/').filter(Boolean);
}
export const go = (path: string) => { location.hash = `#/${path}`; };

export function App() {
  const route = useHash();
  const [dark, setDark] = useState(() => localStorage.getItem('theme') !== 'light');
  const [lang, setLangState] = useState<Lang>(getLang());
  useEffect(() => { setLang(lang); }, [lang]);
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); localStorage.setItem('theme', dark ? 'dark' : 'light'); }, [dark]);
  const { data: list } = useResource<any[]>('/research', 4000);
  const page = route[0] ?? '';

  return (
    <div key={lang} className="flex h-full">
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-line bg-panel">
        <div className="flex h-[46px] items-center gap-2 border-b border-line px-3.5">
          <div className="grid size-[22px] place-items-center rounded-[6px] bg-accent text-accent-ink"><Sigma size={13} strokeWidth={2.6} /></div>
          <div className="leading-tight">
            <div className="text-[12.5px] font-semibold tracking-tight">{t('MathLab Studio')}</div>
            <div className="mono text-[9.5px] text-ink-3">mathlab-research-v1</div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5 p-2">
          <NavItem icon={<LayoutGrid size={14} />} label={t('Overview')} active={page === ''} onClick={() => go('')} />
          <NavItem icon={<Plus size={14} />} label={t('New research')} active={page === 'new'} onClick={() => go('new')} />
          <NavItem icon={<Cog size={14} />} label={t('Settings')} active={page === 'settings'} onClick={() => go('settings')} />
        </nav>
        <div className="mt-2 flex items-center justify-between px-3.5 pb-1.5 text-[10.5px] font-medium tracking-[0.06em] text-ink-3 uppercase">
          <span>{t('Projects')}</span><span className="mono">{list?.length ?? 0}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {(list ?? []).map((r) => (
            <button key={r.id} onClick={() => go(`r/${r.id}`)}
              className={cn('group flex w-full items-start gap-2 rounded-[6px] px-2 py-1.5 text-left transition-colors hover:bg-panel-2', route[1] === r.id && 'bg-panel-2')}>
              <span className="mt-[5px]"><Dot tone={toneOf(r.state)} live={r.running} /></span>
              <span className="min-w-0">
                <span className="line-clamp-2 text-[12px] leading-snug text-ink">{r.title}</span>
                <span className="block text-[10px] text-ink-3">{stateLabel(r.state)} · r{r.round}</span>
              </span>
            </button>
          ))}
          {list && !list.length && <div className="px-2 py-3 text-[11.5px] text-ink-3">{t('No research yet.')}</div>}
        </div>
        <div className="flex items-center gap-1 border-t border-line px-3 py-2">
          <span className="mr-auto flex items-center gap-1.5 text-[10.5px] text-ink-3"><FlaskConical size={12} /> {t('local-first · loopback')}</span>
          <button aria-label={t('Language')} onClick={() => { const n = lang === 'zh' ? 'en' : 'zh'; setLang(n); setLangState(n); }} className="mono rounded-[5px] px-1.5 py-0.5 text-[10.5px] text-ink-3 hover:bg-panel-2 hover:text-ink">{lang === 'zh' ? 'EN' : '中文'}</button>
          <button aria-label={t('Toggle theme')} onClick={() => setDark(!dark)} className="rounded-[5px] p-1 text-ink-3 hover:bg-panel-2 hover:text-ink">{dark ? <Sun size={13} /> : <Moon size={13} />}</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-hidden">
        {page === '' && <Overview list={list ?? []} />}
        {page === 'new' && <NewResearch />}
        {page === 'settings' && <Settings />}
        {page === 'r' && route[1] && <Research key={route[1]} id={route[1]} tab={route[2] ?? 'workflow'} />}
      </main>
    </div>
  );
}

function NavItem({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cn('flex h-[30px] items-center gap-2 rounded-[6px] px-2 text-[12.5px] transition-colors', active ? 'bg-panel-2 text-ink' : 'text-ink-2 hover:bg-panel-2 hover:text-ink')}>
      <span className={active ? 'text-accent' : 'text-ink-3'}>{icon}</span>{label}
    </button>
  );
}
