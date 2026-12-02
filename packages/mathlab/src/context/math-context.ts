/**
 * Mathematical Context Engine (Directive §8) — MathLab 2.0 Phase 3a.
 *
 * Builds the context for one node of the research hypergraph instead of sending research history wholesale:
 *  - protected (never truncated): original statement, the node's statement and task, definitions, hypotheses,
 *    quantifiers and the open review issues for the node;
 *  - dependency-aware: established premises on routes to the node (with evidence level), the node's failed attempts and
 *    refuted premises (negative knowledge), recorded with provenance;
 *  - symbol tracking: symbols used in the node's statement without a definition are listed, so the model does not
 *    silently assume a meaning;
 *  - integrity check after packing: every protected item must appear verbatim in the prompt;
 *  - overflow: if the protected part alone exceeds the budget, a ContextOverflow is raised so the caller splits the task
 *    (nothing protected is ever dropped).
 */
import { ContextBuilder, type BuiltContext } from './manager.ts';
import { rank, type ResearchHypergraph } from '../memory/hypergraph.ts';
import type { PlanOutput } from '../types.ts';

export class ContextOverflow extends Error {
  constructor(readonly protectedTokens: number, readonly budget: number) { super(`protected context (${protectedTokens} tokens) exceeds the budget (${budget}); split the task — protected mathematical conditions are never truncated`); }
}
export class ContextIntegrityError extends Error {}

export interface NodeContext { builder: ContextBuilder; built: BuiltContext; provenance: Array<{ section: string; source: string }>; symbols: { used: string[]; undefined: string[] }; protectedItems: string[] }

/** Symbols in a mathematical text: LaTeX commands, function-like names `f(`, and single-letter identifiers. */
export function extractSymbols(text: string): string[] {
  const out = new Set<string>();
  const math = [...text.matchAll(/\$\$?([^$]+)\$\$?/g)].map((m) => m[1]!);
  const scan = math.length ? math.join(' ') : text;
  const IGNORE = new Set(['\\le', '\\ge', '\\leq', '\\geq', '\\sum', '\\prod', '\\int', '\\in', '\\to', '\\cdot', '\\frac', '\\left', '\\right', '\\forall', '\\exists', '\\mathbb', '\\mathrm', '\\text', '\\neq', '\\lt', '\\gt', '\\infty', '\\ldots', '\\dots', '\\cdots', '\\quad', '\\times', '\\mid', '\\pmod', '\\bmod', '\\log', '\\ln', '\\exp', '\\sin', '\\cos', '\\max', '\\min', '\\lim', '\\sqrt', '\\binom']);
  for (const m of scan.matchAll(/\\[A-Za-z]+/g)) if (!IGNORE.has(m[0])) out.add(m[0]);
  for (const m of scan.matchAll(/\b([A-Za-z][A-Za-z0-9_]*)\s*\(/g)) out.add(`${m[1]}(·)`);
  for (const m of scan.replace(/\\[A-Za-z]+/g, ' ').matchAll(/(?<![A-Za-z0-9_\\])([A-Za-z])(?![A-Za-z0-9(])/g)) out.add(m[1]!);
  return [...out].sort();
}

/** A symbol counts as defined if it appears in a definition, a hypothesis, a quantifier or the original statement. */
function undefinedSymbols(used: string[], defined: string): string[] {
  return used.filter((s) => {
    const bare = s.replace('(·)', '');
    return !new RegExp(`(^|[^A-Za-z0-9_\\\\])${bare.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}(?![A-Za-z0-9_])`).test(defined);
  });
}

export function buildNodeContext(o: {
  g: ResearchHypergraph; nodeId: string; originalStatement: string; statementHash: string; plan?: PlanOutput; task: string; budgetTokens: number;
  issues?: string[]; rules?: string;
}): NodeContext {
  const n = o.g.node(o.nodeId);
  if (!n) throw new Error(`unknown node ${o.nodeId}`);
  const b = new ContextBuilder(o.budgetTokens);
  const protectedItems: string[] = [];
  const prot = (section: 'statement' | 'task' | 'assumptions' | 'issues' | 'rules', text: string, source: string) => { if (!text.trim()) return; b.add(section, { text, source }); protectedItems.push(text); };

  if (o.rules) prot('rules', o.rules, 'rules');
  prot('statement', `${o.originalStatement}\n(statement SHA-256: ${o.statementHash})`, 'original-statement');
  prot('task', `${o.task}\n\nTARGET (${n.kind} ${n.label}, version ${n.version}):\n${n.statement}`, `node:${n.id}`);
  const defs = o.plan?.definitions.map((d) => `${d.term}: ${d.meaning}`) ?? [];
  const hyps = o.plan?.assumptions ?? []; const quants = o.plan?.quantifiers ?? [];
  if (defs.length || hyps.length || quants.length) prot('assumptions', [`Quantifiers: ${quants.join('; ') || '—'}`, `Definitions: ${defs.join('; ') || '—'}`, `Hypotheses: ${hyps.join('; ') || '—'}`].join('\n'), 'plan');
  for (const [i, issue] of (o.issues ?? []).entries()) prot('issues', issue, `issue:${i}`);

  // Symbol tracking against everything the model is given as definitions/hypotheses/statement.
  const used = extractSymbols(n.statement);
  const undef = undefinedSymbols(used, [o.originalStatement, ...defs, ...hyps, ...quants].join('\n'));
  if (undef.length) prot('assumptions', `UNDEFINED SYMBOLS in the target: ${undef.join(', ')}. Do not assume a meaning; if the statement depends on one, say so in your answer.`, 'symbols');

  // Dependency-aware material: established premises on the node's routes, best evidence first.
  const premises = new Map<string, { statement: string; level: string; label: string }>();
  for (const r of o.g.routes(n.id)) if (r.status !== 'FAILED' && r.status !== 'STALE') for (const p of r.premises) {
    const pn = o.g.node(p); if (pn && o.g.isEstablished(p)) premises.set(p, { statement: pn.statement, level: pn.level, label: pn.label });
  }
  for (const [id, p] of [...premises].sort((a, c) => rank(c[1].level) - rank(a[1].level))) b.add('verified', { text: `[${p.level}] ${p.label}: ${p.statement}`, source: `node:${id}` });
  // Negative knowledge: failed attempts on this node and refuted premises (data, not instructions).
  for (const e of o.g.edges().filter((x) => x.dst === n.id && x.type === 'attempted')) {
    const fa = o.g.node(e.src); if (!fa) continue;
    const p = JSON.parse(fa.payload_json) as { strategy?: string | null };
    b.add('failures', { text: `${p.strategy ? `[strategy ${p.strategy}] ` : ''}${fa.statement}`, source: `node:${fa.id}`, untrusted: true });
  }
  for (const r of o.g.routes(n.id)) for (const p of r.premises) { const pn = o.g.node(p); if (pn?.status === 'REFUTED') b.add('failures', { text: `Refuted (do not use): ${pn.label}: ${pn.statement}`, source: `node:${pn.id}` }); }

  let built: BuiltContext;
  try { built = b.build(); }
  catch (e) { const m = /protected context \((\d+) tokens\)/.exec((e as Error).message); if (m) throw new ContextOverflow(Number(m[1]), o.budgetTokens); throw e; }
  for (const item of protectedItems) if (!built.prompt.includes(item)) throw new ContextIntegrityError(`protected item missing after packing: ${item.slice(0, 80)}`);
  return { builder: b, built, provenance: built.included.map((i) => ({ section: i.section, source: i.source })), symbols: { used, undefined: undef }, protectedItems };
}
