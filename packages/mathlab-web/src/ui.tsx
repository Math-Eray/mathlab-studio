import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import katex from 'katex';
import { useMemo, type ButtonHTMLAttributes, type ReactNode } from 'react';

export type { Tone };
export const cn = (...a: Array<string | false | null | undefined>) => twMerge(clsx(a));

type Tone = 'ok' | 'run' | 'warn' | 'bad' | 'idle' | 'accent' | 'plain';
const toneText: Record<Tone, string> = { ok: 'text-ok', run: 'text-run', warn: 'text-warn', bad: 'text-bad', idle: 'text-ink-3', accent: 'text-accent', plain: 'text-ink-2' };
const toneBg: Record<Tone, string> = { ok: 'bg-ok', run: 'bg-run', warn: 'bg-warn', bad: 'bg-bad', idle: 'bg-idle', accent: 'bg-accent', plain: 'bg-ink-3' };

export function Dot({ tone, live }: { tone: Tone; live?: boolean }) {
  return <span className={cn('inline-block size-[7px] shrink-0 rounded-full', toneBg[tone], live && 'pulse')} />;
}

export function Badge({ tone = 'plain', children, className, mono }: { tone?: Tone; children: ReactNode; className?: string; mono?: boolean }) {
  // Plain = a neutral tag (5% ink, hairline). Colour is reserved for status.
  return (
    <span className={cn('inline-flex h-[22px] items-center gap-1.5 rounded-[6px] border px-2 text-[11.5px] font-medium whitespace-nowrap', toneText[tone], mono && 'mono text-[11px]', className)}
      style={{ borderColor: tone === 'plain' ? 'var(--line)' : `color-mix(in oklab, var(--${tone === 'accent' ? 'accent' : tone}) 28%, transparent)`, background: tone === 'plain' ? 'color-mix(in oklab, var(--ink) 4%, transparent)' : `color-mix(in oklab, var(--${tone === 'accent' ? 'accent' : tone}) 8%, transparent)` }}>
      {children}
    </span>
  );
}

export function Button({ variant = 'ghost', size = 'md', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'outline' | 'danger'; size?: 'sm' | 'md' }) {
  // Primary = ink solid; secondary = paper with a hairline border. Hover only changes the border and lifts 1px.
  return (
    <button {...p} className={cn(
      'inline-flex items-center justify-center gap-1.5 rounded-[10px] font-medium whitespace-nowrap transition-[background,color,border-color,transform,opacity] duration-150 disabled:pointer-events-none disabled:opacity-40',
      size === 'sm' ? 'h-[30px] px-3 text-[12.5px]' : 'h-[38px] px-4 text-[13.5px]',
      variant === 'primary' && 'bg-ink text-bg hover:-translate-y-px hover:opacity-90',
      variant === 'ghost' && 'text-ink-2 hover:bg-panel-2 hover:text-ink',
      variant === 'outline' && 'border border-line-strong bg-panel text-ink hover:-translate-y-px hover:border-ink-3',
      variant === 'danger' && 'border border-line-strong bg-panel text-bad hover:border-bad',
      className)} />
  );
}

export function Panel({ title, actions, children, className, bodyClass, sub }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; sub?: ReactNode }) {
  return (
    <section className={cn('flex min-h-0 flex-col rounded-[14px] border border-line bg-panel', className)}>
      {title !== undefined && (
        <header className="flex min-h-[46px] shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-2">
          <h3 className="text-[13.5px] font-semibold text-ink">{title}</h3>
          {sub && <span className="text-[12px] text-ink-3">{sub}</span>}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">{actions}</div>
        </header>
      )}
      <div className={cn('min-h-0 flex-1', bodyClass)}>{children}</div>
    </section>
  );
}

/** Page title: serif display heading, one line of context, actions on the right. No eyebrow labels. */
export function PageHeader({ title, children, actions, className }: { title: ReactNode; children?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-3', className)}>
      <div className="min-w-0 max-w-[720px]">
        <h1 className="display text-[40px] leading-[1.02] text-ink">{title}</h1>
        {children && <div className="mt-2 text-[14px] leading-relaxed text-ink-2">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Statistics strip: columns divided by hairlines, serif numerals. */
export function StatStrip({ items, className }: { items: Array<{ label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: Tone }>; className?: string }) {
  return (
    <div className={cn('grid overflow-hidden rounded-[14px] border border-line bg-panel', className)} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((it, i) => (
        <div key={i} className={cn('flex min-w-0 flex-col gap-1 px-5 py-4', i > 0 && 'border-l border-line')}>
          <span className={cn('display text-[34px] leading-none', it.tone ? toneText[it.tone] : 'text-ink')}>{it.value}</span>
          <span className="truncate text-[12.5px] text-ink-2">{it.label}</span>
          {it.hint && <span className="truncate text-[11.5px] text-ink-3">{it.hint}</span>}
        </div>
      ))}
    </div>
  );
}

/** Document-style entry: a narrow identifier column and the content column. */
export function Entry({ left, children, className, onClick, active }: { left: ReactNode; children: ReactNode; className?: string; onClick?: () => void; active?: boolean }) {
  const body = (
    <>
      <div className="w-[132px] shrink-0 pt-0.5 max-[720px]:w-full">{left}</div>
      <div className="min-w-0 flex-1">{children}</div>
    </>
  );
  const cls = cn('flex gap-6 px-5 py-4 text-left max-[720px]:flex-col max-[720px]:gap-2', onClick && 'w-full transition-colors hover:bg-panel-2/70', active && 'bg-accent-soft/60', className);
  return onClick ? <button type="button" onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>;
}

/** Right-hand evidence drawer. The page stays visible and usable behind it. */
export function Drawer({ open, onClose, title, children, width = 460 }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: number }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <button aria-label="Close" className="absolute inset-0 bg-ink/10" onClick={onClose} />
      <aside className="drawer-in relative flex h-full max-w-full flex-col border-l border-line bg-panel shadow-[var(--shadow)]" style={{ width }}>
        <header className="flex min-h-[56px] items-center gap-3 border-b border-line px-5">
          <h2 className="min-w-0 flex-1 text-[14.5px] font-semibold text-ink">{title}</h2>
          <button autoFocus onClick={onClose} className="rounded-[8px] px-2 py-1 text-[12.5px] text-ink-3 hover:bg-panel-2 hover:text-ink">Esc</button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </aside>
    </div>
  );
}

/** Dated history: mono date column + content. */
export function Timeline({ items }: { items: Array<{ when: ReactNode; title: ReactNode; body?: ReactNode; tone?: Tone }> }) {
  return (
    <ol className="flex flex-col">
      {items.map((it, i) => (
        <li key={i} className={cn('flex gap-5 py-3', i > 0 && 'border-t border-dashed border-line-strong')}>
          <span className="mono w-[96px] shrink-0 pt-0.5 text-[11.5px] text-ink-3">{it.when}</span>
          <div className="min-w-0 flex-1">
            <div className={cn('text-[13.5px] font-medium', it.tone ? toneText[it.tone] : 'text-ink')}>{it.title}</div>
            {it.body && <div className="mt-0.5 text-[13px] leading-relaxed text-ink-2">{it.body}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Horizontal score bar in [0,1]. */
export function ScoreBar({ value, className }: { value: number; className?: string }) {
  return <span className={cn('relative inline-block h-[5px] w-[88px] overflow-hidden rounded-full bg-line', className)} aria-hidden><span className="absolute inset-y-0 left-0 rounded-full bg-ink" style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} /></span>;
}

export const fieldClass = 'w-full rounded-[10px] border border-line-strong bg-panel px-3 py-2 text-[13.5px] text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent';

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: Array<{ id: T; label: ReactNode; count?: number }>; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cn('flex items-center gap-0.5 overflow-x-auto', className)} role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cn('relative flex h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-[13.5px] transition-colors', value === t.id ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink-2')}>
          {t.label}
          {t.count != null && t.count > 0 && <span className="mono rounded-[4px] bg-panel-2 px-1 text-[10px] text-ink-3">{t.count}</span>}
          {value === t.id && <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-ink" />}
        </button>
      ))}
    </div>
  );
}

/** Render text that mixes prose and $…$ / $$…$$ / \(…\) / \[…\] math. Never executes HTML. */
export function Tex({ children, className, block }: { children: string; className?: string; block?: boolean }) {
  const html = useMemo(() => renderMixed(children ?? ''), [children]);
  const Tag = block ? 'div' : 'span';
  return <Tag className={cn('leading-relaxed', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Escaped prose with **bold** and `code` (applied after escaping, so it cannot inject HTML). */
const prose = (s: string) => escapeHtml(s).replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`\n]+?)`/g, '<code class="mono text-[0.92em]">$1</code>').replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, '<span class="underline decoration-[var(--line-strong)] underline-offset-2">$1</span>');
export function renderMixed(src: string): string {
  const out: string[] = [];
  const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g;
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    out.push(prose(src.slice(last, m.index)));
    const display = m[1] !== undefined || m[2] !== undefined;
    const expr = (m[1] ?? m[2] ?? m[3] ?? m[4])!;
    try { out.push(katex.renderToString(expr, { displayMode: display, throwOnError: false, trust: false, strict: 'ignore', maxExpand: 500 })); } catch { out.push(escapeHtml(m[0])); }
    last = m.index + m[0].length;
  }
  out.push(prose(src.slice(last)));
  return out.join('').replace(/\n/g, '<br/>');
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 p-6 text-center">
      {icon && <div className="text-ink-3">{icon}</div>}
      <div className="text-[12.5px] font-medium text-ink-2">{title}</div>
      {children && <div className="max-w-[420px] text-[12px] text-ink-3">{children}</div>}
    </div>
  );
}

export function KV({ k, v, mono }: { k: ReactNode; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-[5px]">
      <span className="shrink-0 text-[11.5px] text-ink-3">{k}</span>
      <span className={cn('min-w-0 truncate text-right text-[12px] text-ink', mono && 'mono text-[11px]')}>{v}</span>
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className="flex flex-col gap-1 rounded-[14px] border border-line bg-panel px-4 py-3">
      <span className={cn('display text-[30px] leading-none', tone ? toneText[tone] : 'text-ink')}>{value}</span>
      <span className="text-[12px] text-ink-2">{label}</span>
      {hint && <span className="text-[11.5px] text-ink-3">{hint}</span>}
    </div>
  );
}

export function Code({ children, className }: { children: string; className?: string }) {
  return <pre className={cn('mono overflow-auto rounded-[10px] border border-line bg-panel-2 p-3 text-[11.5px] leading-[1.55] whitespace-pre-wrap text-ink-2', className)}>{children}</pre>;
}

export const statusTone = (s: string): Tone => (({ VERIFIED: 'ok', SOURCE_BACKED: 'ok', PASS: 'ok', VERIFYING: 'run', UNPROVED: 'warn', NEEDS_REVERIFICATION: 'warn', REVISE: 'warn', INCONCLUSIVE: 'warn', ERROR: 'bad', REFUTED: 'bad', REJECT: 'bad', FAILED: 'bad', CRITICAL: 'bad', MAJOR: 'warn', MINOR: 'idle', NOT_STARTED: 'idle', SUPERSEDED: 'idle', UNVERIFIED: 'warn', MODEL_CLAIMED: 'warn', OPEN: 'warn', ADDRESSED: 'run', RESOLVED: 'ok' } as Record<string, Tone>)[s] ?? 'plain');
