---
name: Counterexample Search
slug: counterexample-search
version: 1.0.0
applicable_domains: [counterexample, false, disprove, search]
tool_requirements: [sympy.run]
permissions: []
---

# Counterexample Search

## Recommended workflow
Search small and degenerate cases first (0, 1, empty, equal parameters, boundary of the domain); then structured families; implement the check as an exact SymPy/integer script that prints COUNTEREXAMPLE_CONFIRMED only when the instance satisfies every hypothesis and violates the conclusion.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
