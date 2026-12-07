import { z } from 'zod';
import type { MemoryStore } from './db.ts';

const Translation = z.object({ title: z.string().trim().max(500).optional(), statement: z.string().trim().min(1).max(20_000) });
export const StatementTranslations = z.object({ zh: Translation.optional(), en: Translation.optional() });
export type StatementTranslations = z.infer<typeof StatementTranslations>;

export function readStatementTranslations(store: MemoryStore, id: string, statementHash: string): StatementTranslations {
  const row = store.get<{ v: string }>('SELECT v FROM meta WHERE k = ?', `statement-translations:${id}:${statementHash}`);
  return row ? StatementTranslations.parse(JSON.parse(row.v)) : {};
}

export function writeStatementTranslations(store: MemoryStore, id: string, statementHash: string, translations: StatementTranslations): void {
  store.run('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v',
    `statement-translations:${id}:${statementHash}`, JSON.stringify(translations));
}
