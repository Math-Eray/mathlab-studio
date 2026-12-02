/**
 * Live model discovery through the vendors' official CLIs — MathLab's own implementation (Phase 1a), written from
 * the CLIs' public behaviour observed on 2026-12-01 (Claude Code 2.1.334, codex-cli 0.172.0; fixtures in
 * test/fixtures). Replaces the former imports of cezar's model catalogues.
 *
 *  - Claude Code: `claude -p --input-format stream-json --output-format stream-json --verbose` answers a
 *    `{"type":"control_request","request":{"subtype":"list_models"}}` line with a `control_response` whose
 *    `response.models[]` carry `value` (what `--model` accepts), `resolvedModel`, `displayName`, `supportedEffortLevels`.
 *  - Codex: `codex app-server` speaks JSON-RPC 2.0 over stdio: `initialize` → `initialized` → `model/list`
 *    (`{data[], nextCursor}`, each with `id`, `displayName`, `hidden`, `supportedReasoningEfforts[].reasoningEffort`,
 *    `defaultReasoningEffort`).
 * Both probes run without a model call (no quota is used) and are bounded in time and output size.
 */
import { spawn } from 'node:child_process';
import { z } from 'zod';
import type { ModelInfo } from './types.ts';

const MAX_MODELS = 200;
const MAX_LINE_BYTES = 2_000_000;

// ─── Claude Code ──────────────────────────────────────────────────────────────

const ClaudeModel = z.object({
  value: z.string().min(1).max(200),
  resolvedModel: z.string().max(200).optional(),
  displayName: z.string().max(200).optional(),
  supportedEffortLevels: z.array(z.string().max(40)).max(20).optional(),
}).passthrough();
const ClaudeControlResponse = z.object({
  type: z.literal('control_response'),
  response: z.object({ subtype: z.string(), request_id: z.string(), response: z.object({ models: z.array(ClaudeModel) }).passthrough().optional(), error: z.string().optional() }).passthrough(),
}).passthrough();

export const CLAUDE_DISCOVERY_ARGS = ['--print', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--safe-mode'];

/** Parse Claude's stream-json lines; returns the models of the `list_models` answer with `requestId`. */
export function parseClaudeListModels(lines: string[], requestId: string): ModelInfo[] {
  for (const line of lines) {
    if (!line.includes('control_response')) continue;
    let raw: unknown; try { raw = JSON.parse(line); } catch { continue; }
    const r = ClaudeControlResponse.safeParse(raw);
    if (!r.success || r.data.response.request_id !== requestId) continue;
    if (r.data.response.subtype !== 'success' || !r.data.response.response) throw new Error(`claude list_models failed: ${r.data.response.error ?? r.data.response.subtype}`);
    const seen = new Set<string>(); const out: ModelInfo[] = [];
    for (const m of r.data.response.response.models.slice(0, MAX_MODELS)) {
      if (seen.has(m.value)) continue; seen.add(m.value);
      out.push({ id: m.value, displayName: m.resolvedModel && m.resolvedModel !== m.value ? `${m.displayName ?? m.value} (${m.resolvedModel})` : m.displayName, efforts: m.supportedEffortLevels ?? [], source: 'live-discovery' });
    }
    if (!out.length) throw new Error('claude list_models returned no models');
    return out;
  }
  throw new Error('claude list_models: no answer for the request');
}

// ─── Codex ────────────────────────────────────────────────────────────────────

const CodexModel = z.object({
  id: z.string().min(1).max(200),
  displayName: z.string().max(200).optional(),
  hidden: z.boolean().optional(),
  supportedReasoningEfforts: z.array(z.object({ reasoningEffort: z.string().max(40) }).passthrough()).max(20).optional(),
  defaultReasoningEffort: z.string().max(40).nullable().optional(),
}).passthrough();
export const CodexModelListPage = z.object({ data: z.array(CodexModel), nextCursor: z.string().nullable().optional() }).passthrough();

export function parseCodexModelList(pages: Array<z.infer<typeof CodexModelListPage>>): ModelInfo[] {
  const seen = new Set<string>(); const out: ModelInfo[] = [];
  for (const p of pages) for (const m of p.data) {
    if (m.hidden || seen.has(m.id) || out.length >= MAX_MODELS) continue; seen.add(m.id);
    out.push({ id: m.id, displayName: m.displayName, efforts: (m.supportedReasoningEfforts ?? []).map((e) => e.reasoningEffort), defaultEffort: m.defaultReasoningEffort ?? undefined, source: 'live-discovery' });
  }
  if (!out.length) throw new Error('codex model/list returned no models');
  return out;
}

// ─── Line-oriented child process session ──────────────────────────────────────

interface LineSession { send(obj: unknown): void; next(match: (o: any) => boolean, timeoutMs: number): Promise<any>; close(): void; lines: string[] }

function lineSession(bin: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv }): LineSession {
  const child = spawn(bin, args, { cwd: opts.cwd, env: opts.env, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines: string[] = []; const waiters: Array<{ match: (o: any) => boolean; resolve: (o: any) => void }> = [];
  let buf = ''; let exited: string | null = null;
  const fail: Array<(e: Error) => void> = [];
  child.stdout.on('data', (d: Buffer) => {
    buf += d.toString('utf8');
    if (buf.length > MAX_LINE_BYTES) { child.kill('SIGKILL'); return; }
    let i; while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1); lines.push(line);
      let o: unknown; try { o = JSON.parse(line); } catch { continue; }
      for (const w of [...waiters]) if (w.match(o)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(o); }
    }
  });
  child.stderr.on('data', () => { /* diagnostics are not needed for discovery */ });
  child.on('error', (e) => { exited = e.message; for (const f of fail) f(e); });
  child.on('exit', (code) => { exited ??= `exited with code ${code}`; for (const f of fail) f(new Error(exited)); });
  child.stdin.on('error', () => { /* child may exit first */ });
  return {
    lines,
    send: (obj) => { if (!exited) child.stdin.write(`${JSON.stringify(obj)}\n`); },
    next: (match, timeoutMs) => new Promise((resolve, reject) => {
      if (exited) return reject(new Error(exited));
      const t = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);
      waiters.push({ match, resolve: (o) => { clearTimeout(t); resolve(o); } });
      fail.push((e) => { clearTimeout(t); reject(e); });
    }),
    close: () => { try { child.stdin.end(); } catch { /* ignore */ } setTimeout(() => { if (child.exitCode === null) child.kill('SIGTERM'); }, 2_000).unref(); },
  };
}

/** Ask the installed `claude` CLI which models it accepts. No model call; bounded by `timeoutMs`. */
export async function discoverClaudeModels(bin: string, opts: { cwd: string; env?: NodeJS.ProcessEnv; timeoutMs?: number }): Promise<ModelInfo[]> {
  const s = lineSession(bin, CLAUDE_DISCOVERY_ARGS, { cwd: opts.cwd, env: opts.env ?? process.env });
  const requestId = `mathlab-list-models-${Date.now()}`;
  try {
    s.send({ type: 'control_request', request_id: requestId, request: { subtype: 'list_models' } });
    await s.next((o) => o?.type === 'control_response' && o?.response?.request_id === requestId, opts.timeoutMs ?? 30_000);
    return parseClaudeListModels(s.lines, requestId);
  } finally { s.close(); }
}

/** Ask `codex app-server` for its model catalogue (all pages, bounded). No model call. */
export async function discoverCodexModels(bin: string, opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs?: number; maxPages?: number }): Promise<ModelInfo[]> {
  const s = lineSession(bin, ['app-server'], { cwd: opts.cwd, env: opts.env });
  const timeout = opts.timeoutMs ?? 30_000; let id = 0;
  const call = async (method: string, params: unknown) => {
    const rid = ++id;
    s.send({ jsonrpc: '2.0', id: rid, method, params });
    const r = await s.next((o) => o?.id === rid && ('result' in o || 'error' in o), timeout);
    if (r.error) throw new Error(`codex ${method}: ${r.error.message ?? JSON.stringify(r.error)}`);
    return r.result;
  };
  try {
    await call('initialize', { clientInfo: { name: 'mathlab-studio', version: '2' } });
    s.send({ jsonrpc: '2.0', method: 'initialized' });
    const pages: Array<z.infer<typeof CodexModelListPage>> = []; let cursor: string | null | undefined;
    for (let i = 0; i < (opts.maxPages ?? 10); i++) {
      const page = CodexModelListPage.parse(await call('model/list', cursor ? { cursor, includeHidden: false } : { includeHidden: false }));
      pages.push(page); cursor = page.nextCursor;
      if (!cursor) break;
    }
    return parseCodexModelList(pages);
  } finally { s.close(); }
}
