/**
 * Structured summary of a Lean run for the next model attempt: line/column, the message, the source line,
 * and the unsolved goals — bounded in size, never the whole raw log.
 */
export interface LeanDiagnostic {
  line: number; column: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
  goals: string[];
  sourceLine?: string;
}

const HEADER = /^(?:[^\n:]*?):(\d+):(\d+): (error|warning|info):[ ]?(.*)$/;

/** Parse Lean's `file:line:col: severity: message` output (multi-line messages included). */
export function parseLeanDiagnostics(output: string, source?: string): LeanDiagnostic[] {
  const lines = output.split('\n');
  const out: LeanDiagnostic[] = [];
  let cur: { d: LeanDiagnostic; body: string[] } | null = null;
  const flush = () => {
    if (!cur) return;
    const body = cur.body.join('\n').trim();
    cur.d.message = [cur.d.message, body].filter(Boolean).join('\n').trim();
    cur.d.goals = extractGoals(cur.d.message);
    if (source) cur.d.sourceLine = source.split('\n')[cur.d.line - 1]?.trim();
    out.push(cur.d); cur = null;
  };
  for (const l of lines) {
    const m = HEADER.exec(l);
    if (m) { flush(); cur = { d: { line: Number(m[1]), column: Number(m[2]), severity: m[3] as LeanDiagnostic['severity'], message: m[4]!, goals: [] }, body: [] }; continue; }
    if (cur) cur.body.push(l);
  }
  flush();
  return out;
}

/** Goals in an "unsolved goals" (or similar) message: blocks ending in a `⊢` line. */
export function extractGoals(message: string): string[] {
  if (!/⊢/.test(message)) return [];
  const afterHeader = message.replace(/^[^\n]*\n?/, (h) => (/⊢/.test(h) ? h : ''));
  const blocks = afterHeader.split(/\n\s*\n|(?=^case [^\n]*$)/m).map((b) => b.trim()).filter((b) => /⊢/.test(b));
  return blocks.map((b) => b.replace(/\s+/g, ' '));
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A short, structured summary for the next attempt. */
export function summarizeLeanFailure(r: { stage: string; guardIssues: Array<{ rule: string; detail: string }>; compileOutput: string; untrustedAxioms?: string[] }, source?: string, opts: { maxDiagnostics?: number; maxGoals?: number } = {}): string {
  if (r.stage === 'guard') return `Lean file rejected by the guard before compiling: ${r.guardIssues.map((g) => `${g.rule} (${g.detail})`).join('; ')}.`;
  if (r.stage === 'statement-lock') return 'The locked statement was not found verbatim in the file (the goal may have been changed). Copy it exactly, then `:=` and the proof.';
  if (r.stage === 'toolchain') return `Lean toolchain problem: ${clip(r.compileOutput, 300)}`;
  if (r.stage === 'axioms') return r.untrustedAxioms?.length ? `The proof depends on untrusted axioms: ${r.untrustedAxioms.join(', ')}.` : 'Could not read the `#print axioms` output.';
  const diags = parseLeanDiagnostics(r.compileOutput, source).filter((d) => d.severity === 'error');
  if (!diags.length) return `Lean failed without a parsable error: ${clip(r.compileOutput.trim().split('\n').slice(-6).join(' | '), 600)}`;
  const maxD = opts.maxDiagnostics ?? 5; const maxG = opts.maxGoals ?? 3;
  const parts = diags.slice(0, maxD).map((d, i) => {
    const head = d.message.split('\n')[0]!;
    const lines = [`${i + 1}. line ${d.line}, column ${d.column}: ${clip(head, 300)}`];
    if (d.sourceLine) lines.push(`   source: ${clip(d.sourceLine, 200)}`);
    d.goals.slice(0, maxG).forEach((g, k) => lines.push(`   unsolved goal ${k + 1}: ${clip(g, 400)}`));
    if (d.goals.length > maxG) lines.push(`   (+${d.goals.length - maxG} more goals)`);
    return lines.join('\n');
  });
  if (diags.length > maxD) parts.push(`(+${diags.length - maxD} more errors)`);
  return `Lean errors (${diags.length}):\n${parts.join('\n')}`;
}

/** Suggestions printed by `exact?` / `simp?` ("Try this: …"). */
export function tryThisSuggestions(output: string): string[] {
  const out: string[] = [];
  for (const d of parseLeanDiagnostics(output)) {
    const m = /Try this:\s*([\s\S]*)$/.exec(d.message);
    if (!m) continue;
    for (const raw of m[1]!.split('\n')) {
      const s = raw.replace(/^\s*(?:•|-|\[apply\])\s*/, '').trim();
      if (s && !/^Try this/.test(s)) { out.push(s); break; }
    }
  }
  return out;
}
