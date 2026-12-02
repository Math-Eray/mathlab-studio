# Testing

## Automated suite (`npm run test:mathlab`)
Mock providers are test-only (`MATHLAB_TEST=1`), labelled `provenance: "mock"`, and export marks
the package `isMockRun: true`. Lean and SymPy run **for real** inside the sandbox.

| Area (spec §25) | Test |
|---|---|
| A. known theorem, full pipeline | `engine.test.ts` happy path → WAITING_FOR_HUMAN → approve → COMPLETED, full package |
| B. false statement with counterexample | sandboxed SymPy prints `COUNTEREXAMPLE_CONFIRMED` + referee PASS → REFUTED, main node REFUTED |
| C. hidden logical gap | reviewer "PASS" with a MAJOR issue is downgraded to REVISE → targeted repair prompt contains the issue |
| E. circular argument | proof graph rejects dependency cycles (`units.test.ts`) |
| F. Lean `sorry` / axioms / unsafe | Lean guard unit tests + real-kernel accept/reject test |
| G. wrong formal goal | statement lock rejects weakened/renamed theorems |
| H. known result claimed novel | novelty KNOWN → manuscript reframed → second triple review on a new hash |
| I. fake citations | BibTeX parser + Crossref/arXiv resolution (`literature/citations.ts`, injectable in tests) |
| K. usage limit | solver USAGE_LIMIT → PAUSED with reset time, no substitution, resume replays cached work |
| L. crash | new engine over the same DB resumes; finished solver nodes are not re-called |
| M. prompt injection in papers | injected abstract stays inside `<untrusted_document>`, closing tag neutralised |
| triple review | one REJECT blocks the strict pass (no majority); old hash reviews never count |
| manual handoff | missing Gemini reviewer parks the run; import resumes it |
| billing | Subscription Mode refuses a paid-API slot |
| stagnation | repeated NO_PROGRESS → STAGNATED with a partial package |
| concurrency | counters survive stale snapshots; cross-process run lease |
| integrity | append-only, hash-chained events; secret redaction; global-promotion gate |
| skills | 20 default skills load and match |

Not yet automated: D (missing hypothesis — covered only by reviewer prompts), J (open problems —
no ground truth), quantitative metrics (False Proof Acceptance Rate etc.) — see IMPLEMENTATION_STATUS.

## Tool checks
`node --import tsx packages/mathlab/scripts/check-tools.ts` — real Lean: valid proof PASS,
`sorry`/axiom FAIL (guard), weakened goal FAIL (lock), wrong proof FAIL (kernel), classical proof
PASS with axioms listed; SymPy in Seatbelt; network blocked; reading `~/.codex` blocked.

## Real-provider runs
- `npm run smoke -w @mathlab/engine` (`scripts/smoke-discovery.ts`): live model lists from the installed Claude and Codex CLIs, no model call. (v1 used `smoke-cezar-runners.ts` for real calls through cezar's runners; removed in Phase 1a.)
- End-to-end research with real models: see IMPLEMENTATION_STATUS.md "Verification log".

## Packaging
`sh packages/mathlab/scripts/package-macos.sh` builds the `.app` and `.dmg`; the bundled engine
was started from the app bundle and checked: providers report, `/api/v1/health`, 20 skills, UI
served, foreign `Host` → 403, form POST → 415, ad-hoc signature present.

## Experience library and GitHub sync
- `test/experience.test.ts` covers:
  - distillation (status from evidence, idempotence, versioning, batching);
  - the Markdown projection (files, hashes, parse-back, byte-identical regeneration);
  - cross-project retrieval (TRUSTED/LEAD, sources, current study excluded);
  - token budget and entry cap;
  - a full mock study checking that experience arrives as untrusted data and that planted `~/.claude` personal-memory canaries never appear in any prompt;
  - revocation with dependency invalidation;
  - import isolation;
  - the zip round trip and tamper rejection.
- `test/github-sync.test.ts` runs against a temporary bare repository and clones with a fake gh client. It covers:
  - the local commit (author, message convention, path whitelist, reuse of `results/oeis-<id>/`, README outside the block untouched);
  - approve → push to the research branch only, with a PR;
  - duplicate jobs;
  - collaborator push → CONFLICT (remote untouched);
  - gh not signed in or no write access;
  - unbound/local-only and a default-branch target;
  - offline failure and retry;
  - uncommitted user changes and leaked-secret blocking;
  - deterministic, evidence-gated milestones;
  - README generator/validator cases.
