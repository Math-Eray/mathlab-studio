import { useEffect, useState } from 'react';
import { BookOpen, LayoutGrid, Plus, Settings as Cog, Sun, Moon, Library, BarChart3, FlaskConical, BookMarked, GitBranch } from 'lucide-react';
import { useResource } from './api';
import { cn, Tex } from './ui';
import { Overview } from './pages/Overview';
import { NewResearch } from './pages/NewResearch';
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
  return (
    <svg width="26" height="26" viewBox="0 0 1024 1024" aria-hidden>
      <rect x="40" y="40" width="944" height="944" rx="220" fill="var(--accent)" />
      <path d="M352 318 H676 M352 318 L540 512 L352 706 H676" fill="none" stroke="var(--accent-ink)" strokeWidth="80" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="704" cy="704" r="44" fill="var(--ok)" />
    </svg>
  );
}

export function App() {
  const route = useHash();
  const [dark, setDark] = useState(() => localStorage.getItem('theme-v2') === 'dark');
  const [lang, setLangState] = useState<Lang>(getLang());
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); localStorage.setItem('theme-v2', dark ? 'dark' : 'light'); }, [dark]);
  useEffect(() => { setLang(lang); }, [lang]);
  const { data: list } = useResource<any[]>('/research', 4000);
  const page = route[0] ?? '';

  return (
    <div key={lang} className="flex h-full">
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-line bg-panel">
        <div className="flex h-[58px] items-center gap-2.5 px-4">
          <Mark />
          <div className="display text-[16px] font-semibold tracking-tight text-ink">MathLab Studio</div>
        </div>
        <nav className="flex flex-col gap-0.5 px-2.5">
          <NavItem icon={<LayoutGrid size={15} />} label={L('研究台', 'Research desk')} active={page === ''} onClick={() => go('')} />
          <NavItem icon={<Plus size={15} />} label={L('新建研究', 'New research')} active={page === 'new'} onClick={() => go('new')} />
          <NavItem icon={<Library size={15} />} label={L('知识库', 'Knowledge bank')} active={page === 'knowledge'} onClick={() => go('knowledge')} />
          <NavItem icon={<BookMarked size={15} />} label={L('经验库', 'Experience library')} active={page === 'experience'} onClick={() => go('experience')} />
          <NavItem icon={<GitBranch size={15} />} label={L('GitHub 同步', 'GitHub sync')} active={page === 'github'} onClick={() => go('github')} />
          <NavItem icon={<BarChart3 size={15} />} label={L('基准测试', 'Benchmark arena')} active={page === 'arena'} onClick={() => go('arena')} />
          <NavItem icon={<FlaskConical size={15} />} label={L('策略实验室', 'Strategy lab')} active={page === 'strategies'} onClick={() => go('strategies')} />
          <NavItem icon={<BookOpen size={15} />} label={L('怎么用', 'How it works')} active={page === 'guide'} onClick={() => go('guide')} />
          <NavItem icon={<Cog size={15} />} label={L('设置', 'Settings')} active={page === 'settings'} onClick={() => go('settings')} />
        </nav>
        <div className="mt-5 px-4 pb-2 text-[12px] font-medium text-ink-3">{L('我的研究', 'My studies')}</div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3">
          {(list ?? []).map((r) => {
            const p = computeProgress(r);
            return (
              <button key={r.id} onClick={() => go(`r/${r.id}`)} className={cn('mb-1 w-full rounded-[10px] px-3 py-2.5 text-left transition-colors hover:bg-panel-2', route[1] === r.id && 'bg-accent-soft hover:bg-accent-soft')}>
                <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-ink"><Tex>{r.title}</Tex></span>
                <span className="mt-2 block"><MiniRoute p={p} /></span>
              </button>
            );
          })}
          {list && !list.length && <div className="px-3 py-2 text-[12px] text-ink-3">{L('还没有研究。', 'No studies yet.')}</div>}
        </div>
        <div className="flex items-center gap-1 border-t border-line px-3 py-2.5">
          <span className="mr-auto text-[11.5px] text-ink-3">{L('只在本机运行', 'Runs on this Mac only')}</span>
          <button aria-label={t('Language')} onClick={() => setLangState(lang === 'zh' ? 'en' : 'zh')} className="rounded-[6px] px-2 py-1 text-[11.5px] text-ink-2 hover:bg-panel-2 hover:text-ink">{lang === 'zh' ? 'English' : '中文'}</button>
          <button aria-label={t('Toggle theme')} onClick={() => setDark(!dark)} className="rounded-[6px] p-1.5 text-ink-2 hover:bg-panel-2 hover:text-ink">{dark ? <Sun size={14} /> : <Moon size={14} />}</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-hidden">
        {page === '' && <Overview list={list ?? []} />}
        {page === 'new' && <NewResearch />}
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
  );
}

function NavItem({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cn('flex h-[34px] items-center gap-2.5 rounded-[8px] px-2.5 text-[13.5px] transition-colors', active ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:bg-panel-2 hover:text-ink')}>
      <span className={active ? 'text-accent' : 'text-ink-3'}>{icon}</span>{label}
    </button>
  );
}
