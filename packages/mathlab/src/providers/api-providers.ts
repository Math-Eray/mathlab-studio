/**
 * Official pay-as-you-go API providers. Never used unless the user explicitly assigns a role to
 * API billing (Hybrid/API mode). Keys come from the OS credential store (see util/system.ts).
 *  - GeminiApiProvider: Google Generative Language API (AI Studio key).
 *  - OpenAICompatibleProvider: Meta Model API for Muse Spark (`https://api.meta.ai/v1`), or the
 *    OpenAI API (`https://api.openai.com/v1`) in API mode.
 */
import { BaseProvider, ProviderError, detectUsageLimit, type ExecuteRequest, type ExecuteResult, type HealthReport, type ModelInfo, type ProviderCapabilities } from './types.ts';
import { readSecret } from '../util/system.ts';

/** USD per 1M tokens, if the user configured it. Without a price we track tokens and refuse to guess cost. */
export interface Pricing { inputPerMTok: number; outputPerMTok: number }

async function httpJson(url: string, init: RequestInit & { timeoutMs?: number }, signal: AbortSignal): Promise<any> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), init.timeoutMs ?? 10 * 60_000);
  signal.addEventListener('abort', () => ctl.abort(), { once: true });
  let res: Response;
  try { res = await fetch(url, { ...init, signal: ctl.signal }); }
  catch (e) { if (signal.aborted) throw new ProviderError('CANCELLED', 'cancelled'); throw new ProviderError('TRANSIENT', `network error: ${(e as Error).message}`); }
  finally { clearTimeout(t); }
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new ProviderError('AUTH', `HTTP ${res.status}: ${text.slice(0, 300)}`);
    if (res.status === 429 || detectUsageLimit(text).limited) throw new ProviderError('USAGE_LIMIT', `HTTP ${res.status}: ${text.slice(0, 300)}`);
    if (res.status >= 500) throw new ProviderError('TRANSIENT', `HTTP ${res.status}`);
    throw new ProviderError('CONFIG', `HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  try { return JSON.parse(text); } catch { throw new ProviderError('INVALID_OUTPUT', 'non-JSON response'); }
}

export class GeminiApiProvider extends BaseProvider {
  readonly id = 'gemini-api';
  constructor(private readonly pricing?: Pricing) { super(); }
  private base = 'https://generativelanguage.googleapis.com/v1beta';
  private async key(): Promise<string> {
    const k = await readSecret('gemini_api_key');
    if (!k) throw new ProviderError('AUTH', 'No Gemini API key configured', { remedy: 'Create a key in Google AI Studio and save it in Settings → Providers (stored in macOS Keychain).' });
    return k;
  }
  async authenticate() { return { instructions: 'Create an API key at https://aistudio.google.com/apikey and paste it into Settings → Providers. API usage is billed by Google under its pay-as-you-go terms.' }; }
  async check_authentication() { const k = await readSecret('gemini_api_key'); return { authenticated: !!k, detail: k ? 'API key present in credential store' : 'no API key' }; }
  async discover_models(): Promise<ModelInfo[]> {
    const j = await httpJson(`${this.base}/models?pageSize=200`, { headers: { 'x-goog-api-key': await this.key() } }, new AbortController().signal);
    return (j.models ?? []).filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent')).map((m: any) => ({
      id: String(m.name).replace(/^models\//, ''), displayName: m.displayName, source: 'live-discovery' as const,
      efforts: m.thinking ? ['low', 'medium', 'high'] : [],
    }));
  }
  async discover_capabilities(): Promise<ProviderCapabilities> {
    const models = await this.discover_models().catch(() => []);
    return { provider: this.id, vendor: 'google', billing: 'api', authentication_type: 'api-key', available_models: models, supported_reasoning_levels: ['low', 'medium', 'high'], supports_streaming: true, supports_structured_output: true, supports_resume: false, supports_tools: true, supports_automation: true, automation_policy: { allowed: true, note: 'Official Gemini API under Google\'s API terms; billed per token.', sources: ['https://ai.google.dev/gemini-api/terms'] }, usage_limit_status: this.usage, is_mock: false };
  }
  async health_check(): Promise<HealthReport> {
    const checkedAt = new Date().toISOString();
    const a = await this.check_authentication();
    if (!a.authenticated) return { ok: false, installed: true, authenticated: false, detail: a.detail, checkedAt };
    try { const m = await this.discover_models(); return { ok: m.length > 0, installed: true, authenticated: true, detail: `${m.length} models`, checkedAt }; }
    catch (e) { return { ok: false, installed: true, authenticated: false, detail: (e as Error).message, checkedAt }; }
  }
  protected async executeOnce(req: ExecuteRequest, signal: AbortSignal): Promise<ExecuteResult> {
    if (!req.model) throw new ProviderError('CONFIG', 'Gemini API needs an explicit model id (choose one from discovered models)');
    const t0 = Date.now();
    const body: any = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
      generationConfig: { ...(req.jsonSchema ? { responseMimeType: 'application/json', responseJsonSchema: req.jsonSchema } : {}), ...(req.effort ? { thinkingConfig: { thinkingLevel: req.effort } } : {}) },
    };
    const j = await httpJson(`${this.base}/models/${encodeURIComponent(req.model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': await this.key() }, body: JSON.stringify(body), timeoutMs: req.timeoutMs }, signal);
    const text = (j.candidates?.[0]?.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join('');
    const u = j.usageMetadata ?? {};
    const tokens = (u.promptTokenCount ?? 0) + (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
    const costUsd = this.pricing ? ((u.promptTokenCount ?? 0) * this.pricing.inputPerMTok + ((u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0)) * this.pricing.outputPerMTok) / 1e6 : 0;
    let json: unknown; if (req.jsonSchema) { try { json = JSON.parse(text); } catch { /* validated upstream */ } }
    return { text, json, reportedModel: j.modelVersion ?? req.model, tokens, costUsd, durationMs: Date.now() - t0, provenance: 'live-call' };
  }
}

export class OpenAICompatibleProvider extends BaseProvider {
  constructor(readonly id: string, private readonly opts: { baseUrl: string; secretName: string; vendor: 'meta' | 'openai'; keyUrl: string; terms: string; pricing?: Pricing }) { super(); }
  private async key(): Promise<string> {
    const k = await readSecret(this.opts.secretName);
    if (!k) throw new ProviderError('AUTH', `No API key for ${this.id}`, { remedy: `Create a key at ${this.opts.keyUrl} and save it in Settings → Providers.` });
    return k;
  }
  async authenticate() { return { instructions: `Create an API key at ${this.opts.keyUrl} and save it in Settings → Providers. Billed per token by the vendor.` }; }
  async check_authentication() { const k = await readSecret(this.opts.secretName); return { authenticated: !!k, detail: k ? 'API key present' : 'no API key' }; }
  async discover_models(): Promise<ModelInfo[]> {
    const j = await httpJson(`${this.opts.baseUrl}/models`, { headers: { authorization: `Bearer ${await this.key()}` } }, new AbortController().signal);
    return (j.data ?? []).map((m: any) => ({ id: String(m.id), efforts: [], source: 'live-discovery' as const }));
  }
  async discover_capabilities(): Promise<ProviderCapabilities> {
    const models = await this.discover_models().catch(() => []);
    return { provider: this.id, vendor: this.opts.vendor, billing: 'api', authentication_type: 'api-key', available_models: models, supported_reasoning_levels: [], supports_streaming: true, supports_structured_output: true, supports_resume: false, supports_tools: true, supports_automation: true, automation_policy: { allowed: true, note: 'Official developer API, billed per token.', sources: [this.opts.terms] }, usage_limit_status: this.usage, is_mock: false };
  }
  async health_check(): Promise<HealthReport> {
    const checkedAt = new Date().toISOString();
    const a = await this.check_authentication();
    if (!a.authenticated) return { ok: false, installed: true, authenticated: false, detail: a.detail, checkedAt };
    try { const m = await this.discover_models(); return { ok: true, installed: true, authenticated: true, detail: `${m.length} models`, checkedAt }; }
    catch (e) { return { ok: false, installed: true, authenticated: false, detail: (e as Error).message, checkedAt }; }
  }
  protected async executeOnce(req: ExecuteRequest, signal: AbortSignal): Promise<ExecuteResult> {
    if (!req.model) throw new ProviderError('CONFIG', `${this.id} needs an explicit model id`);
    const t0 = Date.now();
    const body: any = { model: req.model, messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.prompt }] };
    if (req.jsonSchema) body.response_format = { type: 'json_schema', json_schema: { name: 'output', schema: req.jsonSchema, strict: false } };
    if (req.effort) body.reasoning_effort = req.effort;
    const j = await httpJson(`${this.opts.baseUrl}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await this.key()}` }, body: JSON.stringify(body), timeoutMs: req.timeoutMs }, signal);
    const text = String(j.choices?.[0]?.message?.content ?? '');
    const u = j.usage ?? {};
    const costUsd = this.opts.pricing ? ((u.prompt_tokens ?? 0) * this.opts.pricing.inputPerMTok + (u.completion_tokens ?? 0) * this.opts.pricing.outputPerMTok) / 1e6 : 0;
    let json: unknown; if (req.jsonSchema) { try { json = JSON.parse(text); } catch { /* validated upstream */ } }
    return { text, json, reportedModel: j.model ?? req.model, tokens: (u.prompt_tokens ?? 0) + (u.completion_tokens ?? 0), costUsd, durationMs: Date.now() - t0, provenance: 'live-call' };
  }
}
