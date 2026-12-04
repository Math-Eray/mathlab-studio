import { Check, X, Pause, Minus, RotateCcw } from 'lucide-react';
import { cn } from '../ui';
import { L, STAGES, type Progress, type StageStatus } from '../progress';

const ring: Record<StageStatus, string> = {
  done: 'bg-ok text-white border-ok',
  current: 'bg-accent text-accent-ink border-accent pulse',
  blocked: 'bg-panel text-warn border-warn border-2 pulse-warn',
  rework: 'bg-panel text-warn border-warn border-dashed border-2',
  failed: 'bg-bad text-white border-bad',
  todo: 'bg-panel text-ink-3 border-line-strong',
  skipped: 'bg-panel text-ink-3 border-line-strong border-dashed',
};

function Marker({ status, n, size = 34 }: { status: StageStatus; n: number; size?: number }) {
  const icon = status === 'done' ? <Check size={size * 0.48} strokeWidth={3} /> : status === 'failed' ? <X size={size * 0.48} strokeWidth={3} /> : status === 'blocked' ? <Pause size={size * 0.42} strokeWidth={3} /> : status === 'rework' ? <RotateCcw size={size * 0.44} strokeWidth={2.6} /> : status === 'skipped' ? <Minus size={size * 0.42} /> : <span className="display text-[15px] font-semibold">{n}</span>;
  return <span className={cn('relative z-10 grid shrink-0 place-items-center rounded-full border transition-colors', ring[status])} style={{ width: size, height: size }}>{icon}</span>;
}

/** The research route: 8 human stages, current one highlighted, loops called out. */
export function Journey({ p, selected, onSelect, models }: { p: Progress; selected?: string; onSelect?: (key: string) => void; models?: Record<string, string> }) {
  const reviewIdx = STAGES.findIndex((s) => s.key === 'review');
  const loopFrom = p.loops.length ? Math.max(...p.stages.map((s, i) => ((s.status === 'rework' || s.status === 'done') && i > p.currentIndex ? i : -1))) : -1;
  return (
    <div className="graph-paper relative overflow-hidden rounded-[14px] border border-line bg-panel" style={{ backgroundColor: 'var(--panel)' }}>
      <div className="relative bg-panel/88 px-6 pb-6 pt-5" style={{ background: 'color-mix(in oklab, var(--panel) 90%, transparent)' }}>
        {/* horizontal route (wide screens) */}
        <ol className="relative hidden grid-cols-8 lg:grid">
          <div className="absolute left-[6.25%] right-[6.25%] top-[17px] h-[3px] rounded-full bg-line" aria-hidden />
          <div className="absolute left-[6.25%] top-[17px] h-[3px] rounded-full bg-ok transition-[width] duration-700" style={{ width: `${Math.max(0, (Math.min(p.currentIndex, 7) / 7)) * 87.5}%` }} aria-hidden />
          {loopFrom > p.currentIndex && (
            <div className="pointer-events-none absolute -top-3 h-[20px] rounded-t-[12px] border-2 border-b-0 border-dashed" style={{ left: `${((p.currentIndex + 0.5) / 8) * 100}%`, width: `${((loopFrom - p.currentIndex) / 8) * 100}%`, borderColor: 'var(--warn)' }} aria-hidden>
              <span className="absolute -top-[11px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-panel px-2 text-[11px] font-medium text-warn">{L('退回重做', 'sent back')}</span>
            </div>
          )}
          {p.stages.map(({ stage, status, note }, i) => (
            <li key={stage.key} className={cn('flex flex-col items-center rounded-[12px] px-1.5 pb-1.5 text-center transition-colors', onSelect && 'cursor-pointer hover:bg-panel-2/80', selected === stage.key && 'bg-[color-mix(in_oklab,var(--ink)_6%,transparent)]')} onClick={onSelect ? () => onSelect(stage.key) : undefined} role={onSelect ? 'button' : undefined} tabIndex={onSelect ? 0 : undefined} aria-pressed={onSelect ? selected === stage.key : undefined} onKeyDown={onSelect ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(stage.key); } } : undefined}>
              <Marker status={status} n={i + 1} />
              <div className={cn('mt-2.5 text-[13.5px] font-semibold leading-tight', status === 'todo' || status === 'skipped' ? 'text-ink-3' : 'text-ink', (status === 'blocked' || status === 'rework') && 'text-warn', status === 'failed' && 'text-bad')}>{L(stage.zh, stage.en)}</div>
              <div className="mt-1 min-h-[34px] text-[11.5px] leading-snug text-ink-3">{status === 'skipped' ? L('本次不需要', 'not needed') : i === p.currentIndex ? L(stage.zhHint.replace(/^(Claude|Gemini 和 GPT) /, ''), stage.enHint) : ''}</div>
              {models?.[stage.key] && <div className="mono mt-0.5 max-w-full truncate text-[10.5px] text-ink-3" title={models[stage.key]}>{models[stage.key]}</div>}
              {note && <span className={cn('mt-1 rounded-full px-2 py-0.5 text-[11px] font-medium', i === reviewIdx && p.loops.length ? 'bg-warn/12 text-warn' : 'bg-panel-2 text-ink-2')} style={i === reviewIdx && p.loops.length ? { background: 'color-mix(in oklab, var(--warn) 13%, transparent)' } : undefined}>{note}</span>}
            </li>
          ))}
        </ol>
        {/* vertical route (narrow screens) */}
        <ol className="relative flex flex-col gap-0 lg:hidden">
          {p.stages.map(({ stage, status, note }, i) => (
            <li key={stage.key} className={cn('relative flex gap-3 rounded-[10px] pb-4 last:pb-0', onSelect && 'cursor-pointer', selected === stage.key && 'bg-[color-mix(in_oklab,var(--ink)_6%,transparent)]')} onClick={onSelect ? () => onSelect(stage.key) : undefined}>
              {i < p.stages.length - 1 && <span className={cn('absolute left-[16px] top-[34px] h-[calc(100%-34px)] w-[3px] rounded-full', i < p.currentIndex ? 'bg-ok' : 'bg-line')} aria-hidden />}
              <Marker status={status} n={i + 1} />
              <div className="pt-1.5">
                <div className={cn('text-[13.5px] font-semibold', status === 'todo' ? 'text-ink-3' : 'text-ink', status === 'blocked' && 'text-warn', status === 'failed' && 'text-bad')}>{L(stage.zh, stage.en)} {note && <span className="ml-1 text-[11.5px] font-normal text-ink-3">{note}</span>}</div>
                {i === p.currentIndex && <div className="text-[12px] text-ink-3">{L(stage.zhHint, stage.enHint)}</div>}
                {models?.[stage.key] && <div className="mono text-[11px] text-ink-3">{models[stage.key]}</div>}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** Compact route for lists: 8 segments. */
export function MiniRoute({ p }: { p: Progress }) {
  const color: Record<StageStatus, string> = { done: 'var(--ok)', current: 'var(--accent)', blocked: 'var(--warn)', rework: 'var(--warn)', failed: 'var(--bad)', todo: 'var(--line)', skipped: 'var(--line-strong)' };
  return (
    <div className="flex items-center gap-[3px]" role="img" aria-label={p.headline}>
      {p.stages.map(({ stage, status }, i) => (
        <span key={stage.key} title={L(stage.zh, stage.en)} className={cn('h-[6px] flex-1 rounded-full', (status === 'current' || status === 'blocked') && 'h-[8px]')} style={{ background: color[status], opacity: status === 'todo' ? 1 : 1, outline: i === p.currentIndex ? '2px solid color-mix(in oklab, ' + color[status] + ' 25%, transparent)' : undefined, outlineOffset: 1 }} />
      ))}
    </div>
  );
}
