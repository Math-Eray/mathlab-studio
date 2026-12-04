import { useEffect, useState } from 'react';
import { BookOpen, LayoutGrid, Plus, Settings as Cog, Sun, Moon, Library, BarChart3, FlaskConical, BookMarked, GitBranch, Menu, X } from 'lucide-react';
import { useResource } from './api';
import { cn, Tex } from './ui';
import { Overview } from './pages/Overview';
import { NewResearch } from './pages/NewResearch';
import { ContinueResearch } from './pages/ContinueResearch';
import { DiscoverResearch } from './pages/DiscoverResearch';
import { Research } from './pages/Research';
import { Settings } from './pages/Settings';
import { Guide } from './pages/Guide';
import { KnowledgePage, ArenaPage, StrategyPage } from './pages/Workspace';
import { ExperiencePage, GitHubSyncPage } from './pages/Memory';
import { MiniRoute } from './components/Journey';
import { computeProgress, L } from './progress';
import { t, getLang, setLang, type Lang } from './i18n';

function useHash(): string[] {
  const [h, setH] = useState(() => location.hash.replace(/^#\/?/, ''));
  useEffect(() => { const f = () => setH(location.hash.replace(/^#\/?/, '')); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h.split('/').filter(Boolean);
}
export const go = (path: string) => { location.hash = `#/${path}`; };

function Mark() {
  return <span aria-hidden className="grid size-[28px] place-items-center rounded-[8px] bg-ink text-bg"><span className="display text-[19px] italic leading-none">Σ</span></span>;
}

export function App() {
  const route = useHash();
  const [dark, setDark] = useState(() => localStorage.getItem('theme-v3') === 'dark');
  const [lang, setLangState] = useState<Lang>(getLang());
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); localStorage.setItem('theme-v3', dark ? 'dark' : 'light'); }, [dark]);
  const chooseLang = (l: Lang) => { setLang(l); setLangState(l); };
  useEffect(() => { setLang(getLang()); }, []);
  useEffect(() => { setNavOpen(false); }, [route.join('/')]);
  const { data: list } = useResource<any[]>('/research', 4000);
  const page = route[0] ?? '';

  const sidebar = (
    <aside className="flex h-full w-[244px] shrink-0 flex-col border-r border-line bg-bg">
      <div className="flex h-[64px] items-center gap-2.5 px-5">
        <Mark />
        <div className="text-[15px] font-semibold tracking-tight text-ink">MathLab <span className="display text-[17px] font-normal italic text-ink-2">Studio</span></div>
      </div>
      <nav className="flex flex-col gap-0.5 px-3" aria-label={L('主导航', 'Main')}>
        <NavItem icon={<LayoutGrid size={15} />} label={L('研究台', 'Research desk')} active={page === ''} onClick={() => go('')} />
        <NavItem icon={<Plus size={15} />} label={L('新建研究', 'New research')} active={page === 'new'} onClick={() => go('new')} />
        <div className="mt-4 mb-1 px-2.5 text-[12px] text-ink-3">{L('资料', 'Library')}</div>
        <NavItem icon={<BookMarked size={15} />} label={L('经验库', 'Experience')} active={page === 'experience'} onClick={() => go('experience')} />
        <NavItem icon={<Library size={15} />} label={L('知识库', 'Knowledge bank')} active={page === 'knowledge'} onClick={() => go('knowledge')} />
        <NavItem icon={<GitBranch size={15} />} label={L('GitHub 同步', 'GitHub sync')} active={page === 'github'} onClick={() => go('github')} />
        <div className="mt-4 mb-1 px-2.5 text-[12px] text-ink-3">{L('评估', 'Evaluation')}</div>
        <NavItem icon={<BarChart3 size={15} />} label={L('基准测试', 'Benchmarks')} active={page === 'arena'} onClick={() => go('arena')} />
        <NavItem icon={<FlaskConical size={15} />} label={L('策略实验室', 'Strategy lab')} active={page === 'strategies'} onClick={() => go('strategies')} />
      </nav>
      <div className="mt-5 flex items-baseline justify-between px-5 pb-1.5">
        <span className="text-[12px] text-ink-3">{L('我的研究', 'My studies')}</span>
        {list && <span className="mono text-[11px] text-ink-3">{list.length}</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {(list ?? []).map((r) => {
          const p = computeProgress(r);
          return (
            <button key={r.id} onClick={() => go(`r/${r.id}`)} className={cn('mb-0.5 w-full rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-panel-2', route[1] === r.id && 'bg-[color-mix(in_oklab,var(--ink)_7%,transparent)] hover:bg-[color-mix(in_oklab,var(--ink)_7%,transparent)]')}>
              <span className="line-clamp-2 text-[13px] leading-snug text-ink"><Tex>{r.title}</Tex></span>
              <span className="mt-1.5 block"><MiniRoute p={p} /></span>
            </button>
          );
        })}
        {list && !list.length && <div className="px-2.5 py-2 text-[12.5px] text-ink-3">{L('还没有研究。', 'No studies yet.')}</div>}
      </div>
      <div className="flex items-center gap-1 border-t border-line px-3 py-2.5">
        <button onClick={() => go('guide')} className={cn('flex items-center gap-1.5 rounded-[8px] px-2 py-1 text-[12.5px] text-ink-2 hover:bg-panel-2 hover:text-ink', page === 'guide' && 'text-ink')}><BookOpen size={13} />{L('说明', 'Guide')}</button>
        <button onClick={() => go('settings')} className={cn('flex items-center gap-1.5 rounded-[8px] px-2 py-1 text-[12.5px] text-ink-2 hover:bg-panel-2 hover:text-ink', page === 'settings' && 'text-ink')}><Cog size={13} />{L('设置', 'Settings')}</button>
        <span className="flex-1" />
        <div role="group" aria-label={t('Language')} className="flex rounded-[8px] border border-line p-0.5 text-[11.5px]">
          {(['zh', 'en'] as const).map((l) => <button key={l} aria-pressed={lang === l} onClick={() => chooseLang(l)} className={cn('rounded-[6px] px-1.5 leading-[18px]', lang === l ? 'bg-ink text-bg' : 'text-ink-3 hover:text-ink')}>{l === 'zh' ? '中' : 'EN'}</button>)}
        </div>
        <button aria-label={t('Toggle theme')} onClick={() => setDark(!dark)} className="rounded-[8px] p-1.5 text-ink-2 hover:bg-panel-2 hover:text-ink">{dark ? <Sun size={14} /> : <Moon size={14} />}</button>
      </div>
    </aside>
  );

  return (
    <div key={lang} className="flex h-full">
      <div className="hidden min-[900px]:flex">{sidebar}</div>
      {navOpen && (
        <div className="fixed inset-0 z-50 flex min-[900px]:hidden">
          <div className="drawer-in h-full shadow-[var(--shadow)]">{sidebar}</div>
          <button aria-label={L('关闭菜单', 'Close menu')} className="flex-1 bg-ink/15" onClick={() => setNavOpen(false)} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line px-4 min-[900px]:hidden">
          <button aria-label={L('打开菜单', 'Open menu')} onClick={() => setNavOpen(true)} className="rounded-[8px] p-1.5 text-ink-2 hover:bg-panel-2">{navOpen ? <X size={18} /> : <Menu size={18} />}</button>
          <Mark /><span className="text-[14px] font-semibold">MathLab</span>
        </div>
        <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
          {page === '' && <Overview list={list ?? []} />}
          {page === 'new' && !route[1] && <NewResearch />}
          {page === 'new' && route[1] === 'custom' && <NewResearch custom />}
          {page === 'new' && route[1] === 'github' && <ContinueResearch />}
          {page === 'new' && route[1] === 'muse' && <DiscoverResearch requestId={route[2]} />}
          {page === 'guide' && <Guide />}
          {page === 'settings' && <Settings />}
          {page === 'knowledge' && <KnowledgePage />}
          {page === 'experience' && <ExperiencePage />}
          {page === 'github' && <GitHubSyncPage />}
          {page === 'arena' && <ArenaPage />}
          {page === 'strategies' && <StrategyPage />}
          {page === 'r' && route[1] && <Research key={route[1]} id={route[1]} tab={route[2] ?? 'progress'} />}
        </main>
      </div>
    </div>
  );
}

function NavItem({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-current={active ? 'page' : undefined} className={cn('flex h-[34px] items-center gap-2.5 rounded-[9px] px-2.5 text-[13.5px] transition-colors', active ? 'bg-[color-mix(in_oklab,var(--ink)_7%,transparent)] font-medium text-ink' : 'text-ink-2 hover:bg-panel-2 hover:text-ink')}>
      <span className={active ? 'text-ink' : 'text-ink-3'}>{icon}</span>{label}
    </button>
  );
}
