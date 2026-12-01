---
name: Mathlib Search
slug: mathlib-search
version: 1.0.0
applicable_domains: [mathlib, library search, exact?, apply?]
tool_requirements: [lean.verify]
permissions: []
---

# Mathlib Search

## Recommended workflow
Search Mathlib by the expected statement shape (e.g. Finset.sum_range_succ, Nat.succ_le_iff); confirm the exact name and hypotheses before using a lemma; when Mathlib is unavailable restrict to Lean core/Std lemmas.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
