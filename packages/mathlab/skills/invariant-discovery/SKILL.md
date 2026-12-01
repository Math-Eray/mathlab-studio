---
name: Invariant Discovery
slug: invariant-discovery
version: 1.0.0
applicable_domains: [invariant, monovariant, parity, potential]
tool_requirements: []
permissions: []
---

# Invariant Discovery

## Recommended workflow
Compute candidate invariants (parity, sums mod m, potential functions) on simulated runs; prove invariance for every allowed move; for monovariants prove strict decrease and well-foundedness.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
