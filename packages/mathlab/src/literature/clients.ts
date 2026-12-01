/**
 * Scholarly-database tool layer (spec §7). Public APIs only, polite rate limits, generic
 * User-Agent (no personal data). Everything returned here is UNTRUSTED DATA: abstracts and titles
 * are later wrapped in <untrusted_document> blocks and never interpreted as instructions.
 * Records start as UNVERIFIED unless the identifier was resolved against its registry.
 */
import type { LiteratureRecord } from '../types.ts';

const UA = 'MathLabStudio/0.1 (local single-user research tool)';
const lastCall = new Map<string, number>();
async function politeFetch(host: string, url: string, minGapMs: number, signal?: AbortSignal): Promise<Response> {
  const wait = (lastCall.get(host) ?? 0) + minGapMs - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall.set(host, Date.now());
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30_000);
  signal?.addEventListener('abort', () => ctl.abort(), { once: true });
  try { return await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json, application/atom+xml;q=0.9' }, signal: ctl.signal }); }
  finally { clearTimeout(t); }
}

const base = (p: Partial<LiteratureRecord> & { paperId: string; title: string; source: string }): LiteratureRecord => ({
  doi: null, arxivId: null, authors: [], publicationDate: null, sourceUrl: null, accessStatus: 'ABSTRACT_ONLY', abstract: null,
  relevantTheorems: [], location: null, evidence: null, relevance: 0, verification: 'UNVERIFIED', ...p,
});
const decode = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

export async function searchArxiv(query: string, max = 10, signal?: AbortSignal): Promise<LiteratureRecord[]> {
  const url = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(`all:${query}`)}&start=0&max_results=${max}`;
  const res = await politeFetch('arxiv', url, 3000, signal);
  if (!res.ok) throw new Error(`arXiv HTTP ${res.status}`);
  const xml = await res.text();
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const id = /<id>https?:\/\/arxiv\.org\/abs\/([^<]+)<\/id>/.exec(e!)?.[1] ?? '';
    const arxivId = id.replace(/v\d+$/, '');
    return base({
      paperId: `arxiv:${arxivId}`, arxivId, title: decode(/<title>([\s\S]*?)<\/title>/.exec(e!)?.[1] ?? ''), source: 'arxiv',
      authors: [...e!.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => decode(m[1]!)),
      publicationDate: /<published>([^<]+)<\/published>/.exec(e!)?.[1]?.slice(0, 10) ?? null,
      abstract: decode(/<summary>([\s\S]*?)<\/summary>/.exec(e!)?.[1] ?? ''), sourceUrl: `https://arxiv.org/abs/${arxivId}`,
      doi: /<arxiv:doi[^>]*>([^<]+)<\/arxiv:doi>/.exec(e!)?.[1] ?? null,
      verification: arxivId ? 'VERIFIED' : 'UNVERIFIED', // returned by the registry itself
    });
  });
}

export async function searchOpenAlex(query: string, max = 10, signal?: AbortSignal): Promise<LiteratureRecord[]> {
  const res = await politeFetch('openalex', `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${max}`, 200, signal);
  if (!res.ok) throw new Error(`OpenAlex HTTP ${res.status}`);
  const j = (await res.json()) as { results?: any[] };
  return (j.results ?? []).map((w) => {
    let abstract: string | null = null;
    if (w.abstract_inverted_index) { const pos: string[] = []; for (const [word, idx] of Object.entries(w.abstract_inverted_index as Record<string, number[]>)) for (const i of idx) pos[i] = word; abstract = pos.join(' '); }
    return base({
      paperId: `openalex:${String(w.id).split('/').pop()}`, title: String(w.display_name ?? ''), source: 'openalex',
      doi: w.doi ? String(w.doi).replace('https://doi.org/', '') : null, authors: (w.authorships ?? []).map((a: any) => a.author?.display_name).filter(Boolean),
      publicationDate: w.publication_date ?? null, sourceUrl: w.primary_location?.landing_page_url ?? w.id, abstract,
      accessStatus: w.open_access?.is_oa ? 'ABSTRACT_ONLY' : 'ABSTRACT_ONLY', verification: w.doi ? 'VERIFIED' : 'UNVERIFIED',
    });
  });
}

export async function searchSemanticScholar(query: string, max = 10, signal?: AbortSignal): Promise<LiteratureRecord[]> {
  const res = await politeFetch('s2', `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=${max}&fields=title,authors,year,abstract,externalIds,url,publicationDate`, 1100, signal);
  if (res.status === 429) throw new Error('Semantic Scholar rate limit (429)');
  if (!res.ok) throw new Error(`Semantic Scholar HTTP ${res.status}`);
  const j = (await res.json()) as { data?: any[] };
  return (j.data ?? []).map((p) => base({
    paperId: `s2:${p.paperId}`, title: String(p.title ?? ''), source: 'semanticscholar', doi: p.externalIds?.DOI ?? null, arxivId: p.externalIds?.ArXiv ?? null,
    authors: (p.authors ?? []).map((a: any) => a.name), publicationDate: p.publicationDate ?? (p.year ? String(p.year) : null), sourceUrl: p.url ?? null, abstract: p.abstract ?? null,
  }));
}

export async function searchZbmath(query: string, max = 10, signal?: AbortSignal): Promise<LiteratureRecord[]> {
  const res = await politeFetch('zbmath', `https://api.zbmath.org/v1/document/_search?search_string=${encodeURIComponent(query)}&page=0&results_per_page=${max}`, 500, signal);
  if (!res.ok) throw new Error(`zbMATH Open HTTP ${res.status}`);
  const j = (await res.json()) as { result?: any[] };
  return (j.result ?? []).map((d) => base({
    paperId: `zbmath:${d.id}`, title: String(d.title?.title ?? d.title ?? ''), source: 'zbmath',
    authors: (d.contributors?.authors ?? []).map((a: any) => a.name), publicationDate: d.year ? String(d.year) : null,
    doi: (d.links ?? []).find((l: any) => l.type === 'doi')?.identifier ?? null, sourceUrl: d.zbmath_url ?? `https://zbmath.org/?q=an:${d.id}`,
    abstract: d.editorial_contributions?.[0]?.text ? decode(String(d.editorial_contributions[0].text)) : null, verification: 'VERIFIED',
  }));
}

export async function searchOeis(query: string, max = 5, signal?: AbortSignal): Promise<LiteratureRecord[]> {
  const res = await politeFetch('oeis', `https://oeis.org/search?q=${encodeURIComponent(query)}&fmt=json`, 1000, signal);
  if (!res.ok) throw new Error(`OEIS HTTP ${res.status}`);
  const j = (await res.json()) as any;
  const results: any[] = Array.isArray(j) ? j : (j?.results ?? []);
  return results.slice(0, max).map((s) => {
    const a = `A${String(s.number).padStart(6, '0')}`;
    return base({ paperId: `oeis:${a}`, title: `${a}: ${s.name}`, source: 'oeis', sourceUrl: `https://oeis.org/${a}`, abstract: (s.comment ?? []).slice(0, 3).join(' '), accessStatus: 'FULL_TEXT', verification: 'VERIFIED' });
  });
}

/** Resolve a DOI against Crossref; compare the title the manuscript claims. */
export async function verifyDoi(doi: string, claimedTitle?: string, signal?: AbortSignal): Promise<{ exists: boolean; title?: string; titleMatches?: boolean; authors?: string[]; year?: string }> {
  const res = await politeFetch('crossref', `https://api.crossref.org/works/${encodeURIComponent(doi)}`, 200, signal);
  if (res.status === 404) return { exists: false };
  if (!res.ok) throw new Error(`Crossref HTTP ${res.status}`);
  const m = ((await res.json()) as any).message ?? {};
  const title = String((m.title ?? [])[0] ?? '');
  return { exists: true, title, titleMatches: claimedTitle ? titleSimilarity(title, claimedTitle) > 0.8 : undefined, authors: (m.author ?? []).map((a: any) => `${a.given ?? ''} ${a.family ?? ''}`.trim()), year: String(m.issued?.['date-parts']?.[0]?.[0] ?? '') };
}

export async function verifyArxiv(arxivId: string, claimedTitle?: string, signal?: AbortSignal): Promise<{ exists: boolean; title?: string; titleMatches?: boolean }> {
  const res = await politeFetch('arxiv', `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`, 3000, signal);
  if (!res.ok) throw new Error(`arXiv HTTP ${res.status}`);
  const xml = await res.text();
  const entry = /<entry>([\s\S]*?)<\/entry>/.exec(xml)?.[1];
  if (!entry || /<title>Error<\/title>/.test(entry)) return { exists: false };
  const title = decode(/<title>([\s\S]*?)<\/title>/.exec(entry)?.[1] ?? '');
  return { exists: true, title, titleMatches: claimedTitle ? titleSimilarity(title, claimedTitle) > 0.8 : undefined };
}

export function titleSimilarity(a: string, b: string): number {
  const t = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
  const A = t(a), B = t(b); const inter = [...A].filter((w) => B.has(w)).length;
  return inter / Math.max(1, Math.max(A.size, B.size));
}

export interface SearchReport { records: LiteratureRecord[]; queries: string[]; databases: Array<{ name: string; ok: boolean; count: number; error?: string }> }

export async function searchAll(queries: string[], opts: { perSource?: number; signal?: AbortSignal; sources?: string[] } = {}): Promise<SearchReport> {
  const per = opts.perSource ?? 5;
  const fns: Record<string, (q: string, n: number, s?: AbortSignal) => Promise<LiteratureRecord[]>> = { arxiv: searchArxiv, openalex: searchOpenAlex, zbmath: searchZbmath, semanticscholar: searchSemanticScholar };
  const names = opts.sources ?? Object.keys(fns);
  const dbs = new Map<string, { name: string; ok: boolean; count: number; error?: string }>();
  const out: LiteratureRecord[] = [];
  for (const q of queries) {
    await Promise.all(names.map(async (n) => {
      const d = dbs.get(n) ?? { name: n, ok: true, count: 0 };
      try { const r = await fns[n]!(q, per, opts.signal); d.count += r.length; out.push(...r); }
      catch (e) { d.ok = false; d.error = (e as Error).message; }
      dbs.set(n, d);
    }));
  }
  const seen = new Set<string>();
  const dedup = out.filter((r) => { const k = (r.doi ?? r.arxivId ?? r.title).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  return { records: dedup, queries, databases: [...dbs.values()] };
}
