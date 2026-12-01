// Live test of the Muse email bridge: one small literature request. Run again to poll for the reply.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadSettings, ProviderRegistry } from '../src/providers/registry.ts';
import { MuseEmailProvider } from '../src/providers/muse-email.ts';
const settings = loadSettings();
const reg = new ProviderRegistry(settings);
const p = reg.get('muse-email') as MuseEmailProvider;
const req = {
  researchId: 'email-live-test', tag: 'LITERATURE_MUSE-literature',
  system: 'ROLE: Literature Researcher. Return only real, verifiable works with identifiers (DOI or arXiv id). Say whether you read the full text or only the abstract.',
  prompt: 'MathLab connection test. Find 2–3 real references (textbooks or papers) where the identity 1 + 3 + 5 + ... + (2n-1) = n^2 is stated or proved, with DOI/ISBN or arXiv id if available.',
  jsonSchema: { type: 'object', properties: { records: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, authors: { type: 'array', items: { type: 'string' } }, doi: { type: ['string', 'null'] }, arxivId: { type: ['string', 'null'] }, accessStatus: { type: 'string' }, evidence: { type: 'string' } }, required: ['title'] } }, summary: { type: 'string' } }, required: ['records'] },
};
try {
  const r = await p.execute(req);
  console.log('REPLY IMPORTED:', r.reportedModel, '\n', r.text.slice(0, 1500));
} catch (e: any) {
  console.log(e.kind, '-', e.message);
  const id = p.requestId(req);
  const st = join(settings.workspaceRoot, 'email-live-test', 'handoff', `${id}.email.json`);
  if (existsSync(st)) console.log('sent record:', readFileSync(st, 'utf8'));
}
