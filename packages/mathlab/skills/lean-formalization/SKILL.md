---
name: Lean Formalization
slug: lean-formalization
version: 1.0.0
applicable_domains: [lean, formal, mathlib, theorem prover]
tool_requirements: [lean.verify]
permissions: []
---

# Lean Formalization

## Recommended workflow
Name the theorem mathlab_main and copy the locked statement verbatim; avoid Nat subtraction/division pitfalls (truncation) — prefer statements that make the intended semantics explicit; use induction/cases/simp/omega/decide; never use sorry, axioms, native_decide or custom syntax.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
