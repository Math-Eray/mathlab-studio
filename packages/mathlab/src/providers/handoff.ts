/**
 * Manual Handoff provider (spec §3.3/§3.4). For services whose personal subscription may not be
 * automated by a third-party application (Google AI Pro via Antigravity/Gemini app) or that have
 * no developer API (the personal Muse agent).
 *
 * execute() writes `<workspace>/handoff/<id>.request.json` (+ a copyable `.prompt.md`) and throws
 * HANDOFF_PENDING. The engine parks the node in WAITING_FOR_HUMAN. When the user imports the answer
 * (`importResponse`), the same node is re-run and execute() returns the imported answer, labelled
 * `provenance: manual-handoff` together with the model name the user reports.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BaseProvider, ProviderError, type ExecuteRequest, type ExecuteResult, type HealthReport, type ModelInfo, type ProviderCapabilities } from './types.ts';
import { ensureDir } from '../util/system.ts';
import { sha256 } from '../util/core.ts';

export interface HandoffTarget { id: string; label: string; vendor: 'google' | 'meta' | 'openai' | 'anthropic'; instructions: string }

export class ManualHandoffProvider extends BaseProvider {
  readonly id: string;
  constructor(protected readonly target: HandoffTarget, protected readonly handoffDir: (researchId: string) => string) { super(); this.id = target.id; }
  async authenticate() { return { instructions: this.target.instructions }; }
  async check_authentication() { return { authenticated: true, detail: 'manual: the user runs the request in the official client' }; }
  async discover_models(): Promise<ModelInfo[]> { return []; }
  async discover_capabilities(): Promise<ProviderCapabilities> {
    return { provider: this.id, vendor: this.target.vendor, billing: 'manual', authentication_type: 'manual', available_models: [], supported_reasoning_levels: [], supports_streaming: false, supports_structured_output: true, supports_resume: false, supports_tools: false, supports_automation: false, automation_policy: { allowed: true, note: 'User-initiated use of the official client; MathLab only prepares the request and imports the answer.', sources: [] }, usage_limit_status: this.usage, is_mock: false };
  }
  async health_check(): Promise<HealthReport> { return { ok: true, installed: true, authenticated: true, detail: `manual handoff to ${this.target.label}`, checkedAt: new Date().toISOString() }; }

  /** Stable request id: same node input ⇒ same handoff file (idempotent across restarts). */
  requestId(req: ExecuteRequest): string { return `${(req.tag ?? 'task').replace(/[^a-zA-Z0-9_.-]/g, '_')}-${sha256(`${req.system}\n${req.prompt}`).slice(0, 12)}`; }
  paths(req: ExecuteRequest) {
    const dir = ensureDir(this.handoffDir(req.researchId ?? 'adhoc'));
    const id = this.requestId(req);
    return { id, request: join(dir, `${id}.request.json`), prompt: join(dir, `${id}.prompt.md`), response: join(dir, `${id}.response.json`) };
  }

  protected async executeOnce(req: ExecuteRequest): Promise<ExecuteResult> {
    const p = this.paths(req);
    if (existsSync(p.response)) {
      const r = JSON.parse(readFileSync(p.response, 'utf8')) as { text?: string; json?: unknown; reportedModel?: string };
      const r2 = r as { source?: string };
      const label = r.reportedModel ? (r2.source === 'email' ? r.reportedModel : `${r.reportedModel} (user-reported)`) : `${this.target.label} (model not reported)`;
      return { text: r.text ?? JSON.stringify(r.json ?? ''), json: r.json, reportedModel: label, tokens: 0, costUsd: 0, durationMs: 0, provenance: 'manual-handoff' };
    }
    if (!existsSync(p.request)) {
      writeFileSync(p.request, JSON.stringify({ handoffId: p.id, target: this.target.label, createdAt: new Date().toISOString(), system: req.system, prompt: req.prompt, jsonSchema: req.jsonSchema ?? null, requestedModel: req.model ?? null, requestedEffort: req.effort ?? null }, null, 2));
      writeFileSync(p.prompt, [
        `# MathLab handoff → ${this.target.label}`, '', this.target.instructions, '',
        'Paste everything between the lines into a NEW conversation (do not reuse an old one, to keep the review independent).', '', '---', '',
        req.system, '', req.prompt, '',
        req.jsonSchema ? `Answer with ONE JSON object that matches this JSON Schema, and nothing else:\n\n\`\`\`json\n${JSON.stringify(req.jsonSchema, null, 2)}\n\`\`\`` : '', '---',
      ].join('\n'));
    }
    throw new ProviderError('HANDOFF_PENDING', `waiting for the user to run the request in ${this.target.label}`, { handoffId: p.id });
  }

  /** Import the user's answer. Accepts raw JSON text, fenced JSON, or plain text (then wrapped). */
  importResponse(researchId: string, handoffId: string, answer: string, reportedModel?: string, source: 'manual' | 'email' = 'manual'): void {
    const dir = ensureDir(this.handoffDir(researchId));
    let json: unknown;
    try { const m = /```(?:json)?\s*([\s\S]*?)```/.exec(answer); json = JSON.parse(m ? m[1]! : answer); } catch { json = undefined; }
    writeFileSync(join(dir, `${handoffId}.response.json`), JSON.stringify({ text: answer, json, reportedModel, source, importedAt: new Date().toISOString() }, null, 2));
  }
}
