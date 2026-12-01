/** Citation verification for manuscripts: every BibTeX entry must resolve to a real record. */
import { verifyArxiv, verifyDoi } from './clients.ts';

export interface BibEntry { key: string; type: string; fields: Record<string, string> }
export interface CitationCheck { key: string; title?: string; doi?: string; arxiv?: string; status: 'VERIFIED' | 'NOT_FOUND' | 'TITLE_MISMATCH' | 'NO_IDENTIFIER' | 'ERROR'; detail: string }

export function parseBibtex(src: string): BibEntry[] {
  const out: BibEntry[] = [];
  for (const m of src.matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\}/g)) {
    const fields: Record<string, string> = {};
    for (const f of m[3]!.matchAll(/(\w+)\s*=\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)"|(\d+))/g)) fields[f[1]!.toLowerCase()] = (f[2] ?? f[3] ?? f[4] ?? '').replace(/[{}]/g, '').trim();
    out.push({ type: m[1]!.toLowerCase(), key: m[2]!, fields });
  }
  return out;
}

export async function verifyCitations(bibtex: string, signal?: AbortSignal): Promise<CitationCheck[]> {
  const checks: CitationCheck[] = [];
  for (const e of parseBibtex(bibtex)) {
    const title = e.fields.title; const doi = e.fields.doi; const arxiv = e.fields.eprint ?? (/arxiv[:\s]*([\d.]+|[a-z-]+\/\d+)/i.exec(`${e.fields.journal ?? ''} ${e.fields.note ?? ''} ${e.fields.url ?? ''}`)?.[1]);
    try {
      if (doi) {
        const r = await verifyDoi(doi, title, signal);
        checks.push({ key: e.key, title, doi, status: !r.exists ? 'NOT_FOUND' : r.titleMatches === false ? 'TITLE_MISMATCH' : 'VERIFIED', detail: r.exists ? `Crossref: "${r.title}" (${r.year})` : 'DOI does not resolve in Crossref' });
      } else if (arxiv) {
        const r = await verifyArxiv(arxiv, title, signal);
        checks.push({ key: e.key, title, arxiv, status: !r.exists ? 'NOT_FOUND' : r.titleMatches === false ? 'TITLE_MISMATCH' : 'VERIFIED', detail: r.exists ? `arXiv: "${r.title}"` : 'arXiv id not found' });
      } else checks.push({ key: e.key, title, status: 'NO_IDENTIFIER', detail: 'no DOI or arXiv id — cannot be verified automatically' });
    } catch (err) { checks.push({ key: e.key, title, status: 'ERROR', detail: (err as Error).message }); }
  }
  return checks;
}
