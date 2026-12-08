import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { ResearchEngine } from '../engine/orchestrator.ts';
import { sha256 } from '../util/core.ts';
import { readSecret, writeSecret } from '../util/system.ts';

const origin = 'https://zenodo.org';
const input = z.object({
  title: z.string().trim().min(1).max(500),
  author: z.string().trim().min(1).max(200),
  abstract: z.string().trim().min(1).max(12000),
  token: z.string().trim().min(1).max(512).optional(),
});
type Deposition = { id: number; submitted?: boolean; doi?: string; metadata?: { prereserve_doi?: { doi?: string } }; links?: { bucket?: string; record_html?: string; html?: string } };

export function mountZenodoRoutes(api: Hono, engine: ResearchEngine) {
  const working = new Set<string>();
  api.post('/research/:id/zenodo', async (c) => {
    const id = c.req.param('id');
    if (working.has(id)) return c.json({ error: 'Zenodo upload is already in progress.' }, 409);
    working.add(id);
    try {
      const r = engine.research(id);
      const m = engine.working(id).manuscript;
      if (r.state !== 'COMPLETED' || !m?.pdf) throw new Error('Complete the study and build its final PDF before publishing.');
      if (engine.store.get("SELECT 1 FROM node_runs WHERE research_id = ? AND output_json LIKE '%\"provenance\":\"mock\"%'", id)) throw new Error('Mock research cannot be published.');
      const dir = join(r.workspace, 'manuscripts', `v${m.version}`);
      if (sha256(readFileSync(join(dir, 'paper.tex'), 'utf8')) !== m.hash) throw new Error('The final manuscript no longer matches its recorded hash.');
      const path = join(dir, 'paper.pdf');
      if (statSync(path).size > 100 * 1024 * 1024) throw new Error('The final PDF exceeds the upload size limit.');
      const pdf = readFileSync(path);
      if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('The final PDF is invalid.');
      const body = input.parse(await c.req.json());
      const token = body.token ?? await readSecret('zenodo_token');
      if (!token) throw new Error('Enter a Zenodo access token with deposit:write and deposit:actions.');
      if (body.token) await writeSecret('zenodo_token', body.token);

      const request = async (path: string, method: string, payload?: string | Uint8Array, type?: string) => {
        const url = new URL(path, origin);
        if (url.origin !== origin || !url.pathname.startsWith('/api/') || url.username || url.password) throw new Error('Invalid Zenodo API URL.');
        const headers: Record<string, string> = {
          authorization: `Bearer ${token}`,
          accept: 'application/json',
          'user-agent': 'MathLabStudio/1.0 (https://github.com/Math-Eray/mathlab-studio)',
        };
        if (payload !== undefined) headers['content-type'] = type ?? 'application/json';
        const response = await fetch(url, { method, body: payload as BodyInit | undefined, redirect: 'error', signal: AbortSignal.timeout(120_000), headers });
        if (!response.ok) {
          const detail = await response.text().then((t) => {
            try { const j = JSON.parse(t) as { message?: string; errors?: Array<{ field?: string; message?: string }> }; return [j.message, ...(j.errors ?? []).map((e) => `${e.field ?? ''}: ${e.message ?? ''}`)].filter(Boolean).join('; '); }
            catch { return t.slice(0, 200); }
          }).catch(() => '');
          throw new Error(`Zenodo returned HTTP ${response.status} during ${method}${detail ? `: ${detail}` : ''}. Check token scopes (deposit:write, deposit:actions) and verify your Zenodo account email.`);
        }
        return response;
      };
      const key = `zenodo:${id}:${m.hash}`;
      const base = '/api/deposit/depositions';
      const prior = engine.store.get<{ v: string }>('SELECT v FROM meta WHERE k = ?', key);
      const description = body.abstract.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\n', '<br>');
      const metadata = JSON.stringify({ metadata: { title: body.title, creators: [{ name: body.author }],
        description, upload_type: 'publication', publication_type: 'preprint', access_right: 'open', license: 'cc-by-4.0' } });
      let deposit: Deposition;
      if (prior) {
        deposit = await (await request(`${base}/${Number(prior.v)}`, 'GET')).json() as Deposition;
      } else {
        deposit = await (await request(base, 'POST', metadata)).json() as Deposition;
        if (!Number.isSafeInteger(deposit.id) || deposit.id < 1) throw new Error('Zenodo did not return a valid deposition ID.');
        engine.store.run('INSERT INTO meta (k,v) VALUES (?,?)', key, String(deposit.id));
      }
      if (!deposit.submitted) {
        await request(`${base}/${deposit.id}`, 'PUT', metadata);
        const bucket = new URL(deposit.links?.bucket ?? '/', origin);
        if (bucket.origin !== origin || !/^\/api\/files\/[a-zA-Z0-9-]+\/?$/.test(bucket.pathname)) throw new Error('Zenodo did not return a valid file bucket.');
        await request(`${bucket.pathname.replace(/\/$/, '')}/paper.pdf`, 'PUT', new Uint8Array(pdf), 'application/octet-stream');
        deposit = await (await request(`${base}/${deposit.id}/actions/publish`, 'POST')).json() as Deposition;
      }
      const doi = deposit.doi ?? deposit.metadata?.prereserve_doi?.doi ?? null;
      const url = deposit.links?.record_html ?? deposit.links?.html ?? `${origin}/records/${deposit.id}`;
      engine.event(id, 'zenodo.publication_requested', { manuscriptHash: m.hash, depositionId: deposit.id, doi });
      return c.json({ url, doi, submitted: !!deposit.submitted });
    } catch (e) {
      return c.json({ error: e instanceof z.ZodError ? 'Check the required Zenodo metadata.' : (e as Error).message }, 400);
    } finally {
      working.delete(id);
    }
  });
}
