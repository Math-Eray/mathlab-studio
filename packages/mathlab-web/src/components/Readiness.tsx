import { Check, X } from 'lucide-react';
import { cn } from '../ui';
import { L } from '../progress';

export interface Readiness { level: 'ready' | 'submitted' | 'partial' | 'educational' | 'not-ready' | 'refuted'; zh: string; en: string; reasons: Array<{ ok: boolean; zh: string; en: string }> }

const STYLE: Record<Readiness['level'], { color: string; zh: string; en: string }> = {
  ready: { color: 'var(--ok)', zh: '可考虑投稿', en: 'Could submit' },
  submitted: { color: 'var(--accent)', zh: '已投稿', en: 'Submitted' },
  partial: { color: 'var(--warn)', zh: '可发部分结果', en: 'Partial result' },
  educational: { color: 'var(--ink-2)', zh: '已知结果', en: 'Known result' },
  refuted: { color: 'var(--bad)', zh: '已证伪', en: 'Refuted' },
  'not-ready': { color: 'var(--ink-3)', zh: '还不够发表', en: 'Not ready' },
};

export function ReadinessBadge({ r }: { r: Readiness }) {
  const s = STYLE[r.level];
  return <span className="inline-flex h-[24px] shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[12px] font-semibold" style={{ color: s.color, background: `color-mix(in oklab, ${s.color} 12%, transparent)` }}>{L(s.zh, s.en)}</span>;
}

export function ReadinessDetail({ r, compact }: { r: Readiness; compact?: boolean }) {
  return (
    <div>
      <p className="text-[13px] font-medium text-ink">{L(r.zh, r.en)}</p>
      <ul className={cn('mt-2 grid gap-1', !compact && 'sm:grid-cols-2')}>
        {r.reasons.map((x, i) => (
          <li key={i} className="flex items-start gap-1.5 text-[12px] leading-snug text-ink-2">
            <span className={cn('mt-[2px] shrink-0', x.ok ? 'text-ok' : 'text-ink-3')}>{x.ok ? <Check size={13} strokeWidth={3} /> : <X size={13} strokeWidth={3} />}</span>{L(x.zh, x.en)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export const readinessRank: Record<Readiness['level'], number> = { ready: 0, submitted: 1, partial: 2, refuted: 3, educational: 4, 'not-ready': 5 };
