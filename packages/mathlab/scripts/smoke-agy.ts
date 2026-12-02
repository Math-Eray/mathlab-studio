import { loadSettings, saveSettings, ProviderRegistry } from '../src/providers/registry.ts';
import { ANTIGRAVITY_POLICY_NOTE } from '../src/providers/antigravity-cli.ts';
const s = loadSettings();
if (!s.antigravityPolicyAcknowledgedAt) {
  s.antigravityPolicyAcknowledgedAt = new Date().toISOString();
  s.antigravityPolicyAcknowledgement = `User accepted the risk in chat ("I take the risk myself, use agy"). Policy shown: ${ANTIGRAVITY_POLICY_NOTE}`;
  saveSettings(s);
}
const reg = new ProviderRegistry(loadSettings());
const p = reg.get('antigravity-cli');
console.log('health:', JSON.stringify(await p.health_check()));
const schema = { type: 'object', properties: { answer: { type: 'integer' }, reason: { type: 'string' } }, required: ['answer', 'reason'] };
const r = await p.execute({ system: 'You are a terse number theorist.', prompt: 'What is the smallest prime greater than 100?', jsonSchema: schema, model: 'gemini-4-neon-low', timeoutMs: 120_000, researchId: 'smoke' });
console.log('result:', JSON.stringify({ json: r.json, reportedModel: r.reportedModel, tokens: r.tokens, session: r.sessionId, ms: r.durationMs }));
