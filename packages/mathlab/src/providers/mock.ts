/**
 * MOCK provider — unit/integration tests ONLY. It refuses to construct unless MATHLAB_TEST=1, its
 * capabilities say `is_mock: true`, every result is labelled `provenance: 'mock'`, and the export
 * step refuses to produce a research package that contains mock output.
 */
import { BaseProvider, ProviderError, type ExecuteRequest, type ExecuteResult, type HealthReport, type ModelInfo, type ProviderCapabilities } from './types.ts';

export type MockScript = (req: ExecuteRequest, call: number) => unknown | Error | Promise<unknown | Error>;

export class MockProvider extends BaseProvider {
  calls: ExecuteRequest[] = [];
  constructor(readonly id: string, private readonly script: MockScript) {
    super();
    if (process.env.MATHLAB_TEST !== '1') throw new Error('MockProvider is test-only (set MATHLAB_TEST=1)');
  }
  async authenticate() { return { instructions: 'mock' }; }
  async check_authentication() { return { authenticated: true, detail: 'mock' }; }
  async discover_models(): Promise<ModelInfo[]> { return [{ id: `${this.id}-model`, efforts: ['low', 'high'], source: 'configured' }]; }
  async discover_capabilities(): Promise<ProviderCapabilities> {
    return { provider: this.id, vendor: 'local', billing: 'subscription', authentication_type: 'none', available_models: await this.discover_models(), supported_reasoning_levels: ['low', 'high'], supports_streaming: false, supports_structured_output: true, supports_resume: false, supports_tools: false, supports_automation: true, automation_policy: { allowed: true, note: 'TEST MOCK', sources: [] }, usage_limit_status: this.usage, is_mock: true };
  }
  async health_check(): Promise<HealthReport> { return { ok: true, installed: true, authenticated: true, detail: 'MOCK (tests only)', checkedAt: new Date().toISOString() }; }
  protected async executeOnce(req: ExecuteRequest): Promise<ExecuteResult> {
    this.calls.push(req);
    const out = await this.script(req, this.calls.length);
    if (out instanceof ProviderError || out instanceof Error) throw out;
    const text = typeof out === 'string' ? out : JSON.stringify(out);
    return { text, json: typeof out === 'string' ? undefined : out, reportedModel: `${this.id}-model`, tokens: 10, costUsd: 0, durationMs: 1, provenance: 'mock' };
  }
}
