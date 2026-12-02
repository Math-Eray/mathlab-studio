#!/usr/bin/env node
// Transitive closure of relative imports from the given entry files (used for PROVENANCE.md / Phase 1b checks).
// Usage: node packages/mathlab/scripts/import-closure.mjs <entry.ts> [...]
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const seen = new Set(); const ext = new Set();
function walk(f) {
  if (seen.has(f)) return; seen.add(f);
  const s = readFileSync(f, 'utf8');
  for (const m of s.matchAll(/(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const spec = m[1] ?? m[2];
    if (spec.startsWith('.')) { let p = resolve(dirname(f), spec); if (!existsSync(p)) for (const e of ['.ts','.tsx','/index.ts']) if (existsSync(p+e)) { p = p+e; break; } if (existsSync(p)) walk(p); }
    else ext.add(spec);
  }
}
for (const f of process.argv.slice(2)) walk(resolve(f));
const files=[...seen]; let lines=0; for (const f of files) lines += readFileSync(f,'utf8').split('\n').length;
console.log('files', files.length, 'lines', lines); console.log(files.map(f=>f.replace(process.cwd()+'/','')).join('\n')); console.log('external:', [...ext].sort().join(', '));
