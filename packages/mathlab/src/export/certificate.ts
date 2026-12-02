/**
 * Verification certificate (Directive §11 "Certificate Generation", Phase 4b): everything needed to re-check a Lean
 * result and to see exactly what it covers. It certifies the LOCKED FORMAL STATEMENT; how that statement was aligned with
 * the natural-language problem (AI checks or a person) is stated alongside, not folded into the claim.
 */
import { sha256 } from '../util/core.ts';
import { THEOREM_NAME, type LeanReport } from '../tools/lean.ts';

export function verificationCertificate(r: { id: string; statement: string; statement_hash: string }, w: { formal?: { statement: string; hash: string; alignment?: { checks: unknown[]; basis: string } } }, report: Pick<LeanReport, 'fileHash' | 'statementHash' | 'toolchain' | 'leanVersion' | 'axioms' | 'isolation' | 'verifiedAt' | 'mathlib'>, trustedAxioms: string[]) {
  const body = {
    format: 'mathlab-verification-certificate/1',
    researchId: r.id,
    certifies: `Lean 4 kernel check of \`${THEOREM_NAME}\` with the locked formal statement below, using only the listed axioms.`,
    doesNotCertify: 'that the formal statement means the same as the natural-language statement — see alignment',
    naturalStatementHash: r.statement_hash,
    formalStatement: w.formal?.statement ?? null, formalStatementHash: w.formal?.hash ?? null,
    proofFileHash: report.fileHash, lockedStatementHash: report.statementHash,
    toolchain: report.toolchain, leanVersion: report.leanVersion, mathlib: report.mathlib ?? null,
    axiomsUsed: report.axioms, trustedAxioms, isolation: report.isolation, verifiedAt: report.verifiedAt ?? null,
    alignment: w.formal?.alignment ?? { checks: [], basis: 'not recorded (pre-2.0 run)' },
    recheck: 'sh reproduce.sh  (runs `lean Proof.lean` with the pinned toolchain; the output must list exactly axiomsUsed)',
  };
  return { ...body, certificateHash: sha256(JSON.stringify(body)) };
}
