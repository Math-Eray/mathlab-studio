import { Check, X } from 'lucide-react';
import { cn } from '../ui';

export interface Readiness { level: 'ready' | 'submitted' | 'partial' | 'educational' | 'not-ready' | 'refuted'; en: string; reasons: Array<{ ok: boolean; en: string }> }

const STYLE: Record<Readiness["level"], { color: string; en: string }> = {
  ready: { color: 'var(--ok)', en: 'Could submit' },
  submitted: { color: 'var(--accent)', en: 'Submitted' },
  partial: { color: 'var(--warn)', en: 'Partial result' },
  educational: { color: 'var(--ink-2)', en: 'Known result' },
  refuted: { color: 'var(--bad)', en: 'Refuted' },
  'not-ready': { color: 'var(--ink-3)', en: 'Not ready' },
};

export function ReadinessBadge({ r }: { r: Readiness }) {
  const s = STYLE[r.level];
  return <span className="inline-flex h-[24px] shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[12px] font-semibold" style={{ color: s.color, background: `color-mix(in oklab, ${s.color} 12%, transparent)` }}>{s.en}</span>;
}

export function ReadinessDetail({ r, compact }: { r: Readiness; compact?: boolean }) {
  return (
    <div>
      <p className="text-[13px] font-medium text-ink">{r.en}</p>
      <ul className={cn('mt-2 grid gap-1', !compact && 'sm:grid-cols-2')}>
        {r.reasons.map((x, i) => (
          <li key={i} className="flex items-start gap-1.5 text-[12px] leading-snug text-ink-2">
            <span className={cn('mt-[2px] shrink-0', x.ok ? 'text-ok' : 'text-ink-3')}>{x.ok ? <Check size={13} strokeWidth={3} /> : <X size={13} strokeWidth={3} />}</span>{x.en}
          </li>
        ))}
      </ul>
    </div>
  );
}

export const readinessRank: Record<Readiness['level'], number> = { ready: 0, submitted: 1, partial: 2, refuted: 3, educational: 4, 'not-ready': 5 };
