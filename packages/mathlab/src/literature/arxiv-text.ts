/**
 * Fetch clean LaTeX-preserving full-text excerpts from arXiv HTML5 (`/html/<id>`),
 * falling back to `/abs/<id>` when HTML5 is unavailable.
 * Used both automatically during LITERATURE_RESEARCH and on-demand via `/fetch-arxiv`.
 */

export interface ArxivExcerptResult {
  arxivId: string;
  url: string;
  fullTextAvailable: boolean;
  excerpt: string;
}

/** Normalize LaTeX subscript/superscript braces so `p_{2}`, `p_2`, and `p2` all match. */
const normMath = (s: string) => s.toLowerCase().replace(/[_^{}\\]/g, '');

export function stripArxivHtml(raw: string): string {
  const art = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(raw)?.[1] ?? raw;
  return art
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<div[^>]*class="[^"]*ltx_TOC[^"]*"[^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<math\b[^>]*>[\s\S]*?<annotation[^>]*encoding="application\/x-tex"[^>]*>([\s\S]*?)<\/annotation>[\s\S]*?<\/math>/gi, ' $$$1$$ ')
    .replace(/<annotation[^>]*encoding="application\/x-tex"[^>]*>([\s\S]*?)<\/annotation>/gi, ' $$$1$$ ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

function cutClean(text: string, start: number, len: number): string {
  const end = Math.min(text.length, start + len);
  if (end >= text.length) return text.slice(start);
  const tail = text.slice(end, Math.min(text.length, end + 260));
  // Avoid cutting mid-formula: extend past closing `$` or sentence break when nearby.
  const openMath = (text.slice(start, end).match(/\$/g) ?? []).length % 2 === 1;
  if (openMath) {
    const closeIdx = tail.indexOf('$');
    if (closeIdx >= 0) {
      const afterMath = tail.slice(closeIdx + 1);
      const sent = afterMath.search(/[.;]\s|\(\d+\)\s/);
      return text.slice(start, end + closeIdx + 1 + (sent >= 0 && sent < 80 ? sent + 1 : 0));
    }
  }
  const sent = tail.search(/\.\s|\(\d+\)\s/);
  return text.slice(start, end + (sent >= 0 && sent < 160 ? sent + 1 : 0));
}

export function selectRelevantExcerpt(text: string, hintText: string, maxChars = 4400): string {
  if (text.length <= maxChars) return text;
  // Extract math identifiers (e.g. p2 -> p2, b2, c2, d2, Case 2) and section/theorem hints.
  const rawTerms = [
    ...(hintText.match(/\b[a-zA-Z](?:_?\{?\d+\}?)\b/g) ?? []),
    ...(hintText.match(/(?:Section|Sec\.?)\s*\d(?:\.\d)?/gi) ?? []),
    ...(hintText.match(/(?:Case|Theorem|Lemma|Proposition|Corollary)\s*\d+/gi) ?? []),
  ];
  const expanded = new Set<string>();
  for (const t of rawTerms) {
    const n = normMath(t).replace(/\s+/g, ' ').trim();
    if (n.length >= 2) expanded.add(n);
    // If hint asks for `p2`, also boost `case 2`, `b2`, `c2`, `d2`.
    const pm = /^p(\d+)$/.exec(n);
    if (pm) {
      const k = pm[1]!;
      expanded.add(`case ${k}`);
      expanded.add(`b${k}`);
      expanded.add(`c${k}`);
      expanded.add(`d${k}`);
    }
  }
  const terms = [...expanded].slice(0, 14);
  const bodyStart = Math.max(0, text.search(/\b(?:2|3)\s+[A-Z]|\b3\.1\b|\bSection\s*[23]\b/i));

  // Score sliding windows and pick up to 2 distinct high-scoring slices (e.g. definition + explicit formulas).
  const sliceLen = Math.floor(maxChars / 2) - 20;
  const scored: Array<{ pos: number; score: number }> = [];
  for (let pos = bodyStart; pos < text.length; pos += 350) {
    const win = text.slice(pos, pos + sliceLen);
    const nWin = normMath(win);
    let score = 0;
    for (const t of terms) {
      const hits = nWin.split(t).length - 1;
      if (hits > 0) score += 6 + Math.min(4, hits);
    }
    score += Math.min(5, (win.match(/\$\$|\$/g) ?? []).length / 6);
    scored.push({ pos, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const first = scored[0]?.pos ?? bodyStart;
  const second = scored.find((s) => Math.abs(s.pos - first) >= sliceLen)?.pos;
  if (second === undefined) return cutClean(text, first, maxChars);
  const [a, b] = first < second ? [first, second] : [second, first];
  return `${cutClean(text, a, sliceLen)}\n\n[…]\n\n${cutClean(text, b, sliceLen)}`;
}

export async function fetchArxivExcerpt(arxivId: string, hintText = '', opts: { maxChars?: number; signal?: AbortSignal } = {}): Promise<ArxivExcerptResult> {
  const cleanId = arxivId.replace(/^arXiv:/i, '').trim();
  if (!/^\d{4}\.\d{4,5}(?:v\d+)?$/.test(cleanId)) throw new Error('Invalid arXiv identifier');
  const htmlUrl = `https://arxiv.org/html/${cleanId}`;
  const absUrl = `https://arxiv.org/abs/${cleanId}`;
  let fullTextAvailable = false;
  let text = '';
  let sourceUrl = htmlUrl;

  const sig = opts.signal ?? AbortSignal.timeout(20_000);
  const resHtml = await fetch(htmlUrl, { headers: { 'user-agent': 'MathLabStudio/1.0' }, signal: sig }).catch(() => null);
  if (resHtml?.ok) {
    const body = await resHtml.text();
    if (body.length > 1500 && !/HTML is not available/i.test(body)) {
      fullTextAvailable = true;
      text = stripArxivHtml(body);
    }
  }
  if (!text) {
    sourceUrl = absUrl;
    const resAbs = await fetch(absUrl, { headers: { 'user-agent': 'MathLabStudio/1.0' }, signal: opts.signal ?? AbortSignal.timeout(15_000) });
    if (!resAbs.ok) throw new Error(`arXiv returned HTTP ${resAbs.status}`);
    const absBody = await resAbs.text();
    const m = /<blockquote class="abstract[^>]*>([\s\S]*?)<\/blockquote>/i.exec(absBody);
    text = stripArxivHtml(m?.[1] ?? absBody).replace(/^Abstract:\s*/i, '');
  }
  const excerpt = selectRelevantExcerpt(text, hintText, opts.maxChars ?? 4400);
  return { arxivId: cleanId, url: sourceUrl, fullTextAvailable, excerpt };
}
