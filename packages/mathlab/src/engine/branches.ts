/**
 * Branch manager (Phase 2b). A research branch is a line of work on the main statement — the main branch, or an
 * alternative opened when the scheduler switches to another route. Each branch has a priority, an action budget that
 * the kernel charges and enforces, and a ResearchBranch node in the hypergraph. The number of open branches is bounded
 * by the branch expansion budget.
 */
import type { MemoryStore } from '../memory/db.ts';
import type { ResearchHypergraph } from '../memory/hypergraph.ts';
import { newId, nowIso } from '../util/core.ts';

export type BranchStatus = 'ACTIVE' | 'PAUSED' | 'EXHAUSTED' | 'CLOSED' | 'REFUTED' | 'SOLVED';
export interface BranchInfo { id: string; parent_id: string | null; kind: string; status: string; note: string | null; priority: number; max_actions: number; used_actions: number; focus_route: string | null; hg_node: string | null }

export class BranchBudgetExceeded extends Error {}

export class BranchManager {
  constructor(private readonly store: MemoryStore, readonly researchId: string) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS branch_budgets (
      branch_id TEXT PRIMARY KEY, research_id TEXT NOT NULL, priority REAL NOT NULL DEFAULT 0, max_actions INTEGER NOT NULL,
      used_actions INTEGER NOT NULL DEFAULT 0, focus_route TEXT, hg_node TEXT, updated_at TEXT NOT NULL)`);
  }

  /** Register budget bookkeeping for an existing v1 branch (the main branch) if missing. */
  adopt(branchId: string, maxActions: number, g?: ResearchHypergraph): void {
    if (this.store.get('SELECT 1 FROM branch_budgets WHERE branch_id = ?', branchId)) return;
    const hg = g ? g.addNode({ kind: 'ResearchBranch', label: 'main', statement: branchId, payload: { branch: branchId } }).id : null;
    this.store.insert('branch_budgets', { branch_id: branchId, research_id: this.researchId, priority: 1, max_actions: maxActions, used_actions: 0, focus_route: null, hg_node: hg, updated_at: nowIso() });
  }

  /** Open an alternative branch, unless the branch expansion budget is used up (then returns null). */
  open(o: { parent: string; kind: string; note: string; statement: string; statementHash: string; focusRoute?: string; maxActions: number; maxBranches: number; priority?: number; g?: ResearchHypergraph }): string | null {
    const open = this.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM branches WHERE research_id = ? AND status IN ('ACTIVE','PAUSED')", this.researchId)!.n;
    if (open >= o.maxBranches) return null;
    const id = newId('br'); const ts = nowIso();
    this.store.insert('branches', { id, research_id: this.researchId, parent_id: o.parent, kind: o.kind, statement: o.statement, statement_hash: o.statementHash, status: 'ACTIVE', note: o.note, created_at: ts });
    let hg: string | null = null;
    if (o.g) {
      hg = o.g.addNode({ kind: 'ResearchBranch', label: o.kind, statement: id, payload: { branch: id, parent: o.parent, focusRoute: o.focusRoute ?? null } }).id;
      const parentNode = this.info(o.parent)?.hg_node; if (parentNode) o.g.addEdge(hg, parentNode, 'derives');
    }
    this.store.insert('branch_budgets', { branch_id: id, research_id: this.researchId, priority: o.priority ?? 0.5, max_actions: o.maxActions, used_actions: 0, focus_route: o.focusRoute ?? null, hg_node: hg, updated_at: ts });
    return id;
  }

  info(branchId: string): BranchInfo | undefined {
    return this.store.get<BranchInfo>('SELECT b.id, b.parent_id, b.kind, b.status, b.note, bb.priority, bb.max_actions, bb.used_actions, bb.focus_route, bb.hg_node FROM branches b JOIN branch_budgets bb ON bb.branch_id = b.id WHERE b.id = ?', branchId);
  }
  list(): BranchInfo[] {
    return this.store.all<BranchInfo>('SELECT b.id, b.parent_id, b.kind, b.status, b.note, bb.priority, bb.max_actions, bb.used_actions, bb.focus_route, bb.hg_node FROM branches b JOIN branch_budgets bb ON bb.branch_id = b.id WHERE b.research_id = ? ORDER BY b.created_at, b.rowid', this.researchId);
  }

  /** Charge one action to the branch; throws when the branch budget is used up (the kernel, not the policy, enforces). */
  charge(branchId: string): number {
    const b = this.info(branchId); if (!b) throw new Error(`unknown branch ${branchId}`);
    if (b.status !== 'ACTIVE') throw new BranchBudgetExceeded(`branch ${branchId} is ${b.status}`);
    if (b.used_actions >= b.max_actions) { this.setStatus(branchId, 'EXHAUSTED'); throw new BranchBudgetExceeded(`branch ${branchId} used its ${b.max_actions} actions`); }
    this.store.run('UPDATE branch_budgets SET used_actions = used_actions + 1, updated_at = ? WHERE branch_id = ?', nowIso(), branchId);
    return b.used_actions + 1;
  }
  exhausted(): Set<string> { return new Set(this.list().filter((b) => b.status !== 'ACTIVE' || b.used_actions >= b.max_actions).map((b) => b.id)); }
  setStatus(branchId: string, status: BranchStatus): void { this.store.run('UPDATE branches SET status = ? WHERE id = ?', status, branchId); }
}
