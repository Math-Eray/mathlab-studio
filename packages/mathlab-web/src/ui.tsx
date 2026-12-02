import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import katex from 'katex';
import { useMemo, type ButtonHTMLAttributes, type ReactNode } from 'react';

export const cn = (...a: Array<string | false | null | undefined>) => twMerge(clsx(a));

type Tone = 'ok' | 'run' | 'warn' | 'bad' | 'idle' | 'accent' | 'plain';
const toneText: Record<Tone, string> = { ok: 'text-ok', run: 'text-run', warn: 'text-warn', bad: 'text-bad', idle: 'text-ink-3', accent: 'text-accent', plain: 'text-ink-2' };
const toneBg: Record<Tone, string> = { ok: 'bg-ok', run: 'bg-run', warn: 'bg-warn', bad: 'bg-bad', idle: 'bg-idle', accent: 'bg-accent', plain: 'bg-ink-3' };

export function Dot({ tone, live }: { tone: Tone; live?: boolean }) {
  return <span className={cn('inline-block size-[7px] shrink-0 rounded-full', toneBg[tone], live && 'pulse')} />;
}

export function Badge({ tone = 'plain', children, className, mono }: { tone?: Tone; children: ReactNode; className?: string; mono?: boolean }) {
  return (
    <span className={cn('inline-flex h-[20px] items-center gap-1.5 rounded-[5px] border border-line px-1.5 text-[11px] font-medium whitespace-nowrap', toneText[tone], mono && 'mono text-[10.5px]', className)}
      style={{ background: tone === 'plain' ? 'var(--panel-2)' : `color-mix(in oklab, var(--${tone === 'accent' ? 'accent' : tone}) 9%, transparent)` }}>
      {children}
    </span>
  );
}

export function Button({ variant = 'ghost', size = 'md', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'outline' | 'danger'; size?: 'sm' | 'md' }) {
  return (
    <button {...p} className={cn(
      'inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium transition-[background,color,border-color,opacity] duration-150 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1',
      size === 'sm' ? 'h-[26px] px-2 text-[12px]' : 'h-[30px] px-3 text-[12.5px]',
      variant === 'primary' && 'bg-accent text-accent-ink hover:opacity-90',
      variant === 'ghost' && 'text-ink-2 hover:bg-panel-2 hover:text-ink',
      variant === 'outline' && 'border border-line-strong text-ink hover:bg-panel-2',
      variant === 'danger' && 'border border-line-strong text-bad hover:bg-panel-2',
      className)} />
  );
}

export function Panel({ title, actions, children, className, bodyClass, sub }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; sub?: ReactNode }) {
  return (
    <section className={cn('flex min-h-0 flex-col rounded-[10px] border border-line bg-panel', className)}>
      {title !== undefined && (
        <header className="flex h-[38px] shrink-0 items-center gap-2 border-b border-line px-3">
          <h3 className="text-[12px] font-semibold tracking-[0.01em] text-ink">{title}</h3>
          {sub && <span className="text-[11.5px] text-ink-3">{sub}</span>}
          <div className="ml-auto flex items-center gap-1">{actions}</div>
        </header>
      )}
      <div className={cn('min-h-0 flex-1', bodyClass)}>{children}</div>
    </section>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: Array<{ id: T; label: ReactNode; count?: number }>; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cn('flex items-center gap-0.5', className)} role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cn('relative flex h-[34px] items-center gap-1.5 px-2.5 text-[12.5px] transition-colors', value === t.id ? 'text-ink' : 'text-ink-3 hover:text-ink-2')}>
          {t.label}
          {t.count != null && t.count > 0 && <span className="mono rounded-[4px] bg-panel-2 px-1 text-[10px] text-ink-3">{t.count}</span>}
          {value === t.id && <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-accent" />}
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
export function renderMixed(src: string): string {
  const out: string[] = [];
  const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g;
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    out.push(escapeHtml(src.slice(last, m.index)));
    const display = m[1] !== undefined || m[2] !== undefined;
    const expr = (m[1] ?? m[2] ?? m[3] ?? m[4])!;
    try { out.push(katex.renderToString(expr, { displayMode: display, throwOnError: false, trust: false, strict: 'ignore', maxExpand: 500 })); } catch { out.push(escapeHtml(m[0])); }
    last = m.index + m[0].length;
  }
  out.push(escapeHtml(src.slice(last)));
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
    <div className="flex flex-col gap-1 rounded-[10px] border border-line bg-panel px-3.5 py-3">
      <span className="text-[11px] text-ink-3">{label}</span>
      <span className={cn('mono text-[22px] leading-none font-medium tracking-tight', tone ? toneText[tone] : 'text-ink')}>{value}</span>
      {hint && <span className="text-[11px] text-ink-3">{hint}</span>}
    </div>
  );
}

export function Code({ children, className }: { children: string; className?: string }) {
  return <pre className={cn('mono overflow-auto rounded-[8px] border border-line bg-panel-2 p-3 text-[11.5px] leading-[1.55] whitespace-pre-wrap text-ink-2', className)}>{children}</pre>;
}

export const statusTone = (s: string): Tone => (({ VERIFIED: 'ok', SOURCE_BACKED: 'ok', PASS: 'ok', VERIFYING: 'run', UNPROVED: 'warn', NEEDS_REVERIFICATION: 'warn', REVISE: 'warn', INCONCLUSIVE: 'warn', ERROR: 'bad', REFUTED: 'bad', REJECT: 'bad', FAILED: 'bad', CRITICAL: 'bad', MAJOR: 'warn', MINOR: 'idle', NOT_STARTED: 'idle', SUPERSEDED: 'idle', UNVERIFIED: 'warn', MODEL_CLAIMED: 'warn', OPEN: 'warn', ADDRESSED: 'run', RESOLVED: 'ok' } as Record<string, Tone>)[s] ?? 'plain');
