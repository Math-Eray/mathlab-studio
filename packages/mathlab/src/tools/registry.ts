/**
 * Tool Registry (spec §13). Each tool declares schemas, permission, timeout and resource limits.
 * The orchestrator — never a model — invokes tools; models can only *request* computations,
 * which are validated, run in the sandbox and recorded with provenance.
 */
import { z } from 'zod';
import { runPython } from './python.ts';
import { verifyLean } from './lean.ts';

export type Permission = 'compute-sandboxed' | 'network-read' | 'filesystem-workspace';

export interface ToolSpec<I, O> {
  name: string;
  description: string;
  input: z.ZodType<I>;
  permissions: Permission[];
  timeoutMs: number;
  limits: { memoryMb?: number; network: boolean };
  run(input: I, ctx: { signal?: AbortSignal }): Promise<O>;
}

export const sympyTool: ToolSpec<{ code: string }, Awaited<ReturnType<typeof runPython>>> = {
  name: 'sympy.run', description: 'Run a Python script with SymPy/mpmath/Z3 (pinned) in the sandbox; print results to stdout.',
  input: z.object({ code: z.string().max(50_000) }), permissions: ['compute-sandboxed'], timeoutMs: 60_000, limits: { network: false },
  run: (i, ctx) => runPython(i.code, { timeoutMs: 60_000, signal: ctx.signal }),
};

export const leanTool: ToolSpec<{ projectDir: string; source: string; lockedStatement: string; trustedAxioms: string[]; allowMathlib?: boolean }, Awaited<ReturnType<typeof verifyLean>>> = {
  name: 'lean.verify', description: 'Kernel-check a Lean 4 file against a locked statement; report axioms.',
  input: z.object({ projectDir: z.string(), source: z.string().max(500_000), lockedStatement: z.string(), trustedAxioms: z.array(z.string()), allowMathlib: z.boolean().optional() }),
  permissions: ['compute-sandboxed', 'filesystem-workspace'], timeoutMs: 600_000, limits: { network: false },
  run: (i, ctx) => verifyLean(i.projectDir, i.source, i.lockedStatement, { trustedAxioms: i.trustedAxioms, allowMathlib: i.allowMathlib, signal: ctx.signal }),
};

export const TOOLS = { [sympyTool.name]: sympyTool, [leanTool.name]: leanTool } as const;

export function describeTools(): Array<{ name: string; description: string; permissions: Permission[]; timeoutMs: number; network: boolean }> {
  return Object.values(TOOLS).map((t) => ({ name: t.name, description: t.description, permissions: t.permissions, timeoutMs: t.timeoutMs, network: t.limits.network }));
}
