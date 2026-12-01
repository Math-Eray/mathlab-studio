---
name: Proof by Contradiction
slug: proof-by-contradiction
version: 1.0.0
applicable_domains: [contradiction, contrapositive, indirect]
tool_requirements: []
permissions: []
---

# Proof by Contradiction

## Recommended workflow
Write the exact negation (quantifiers flipped) before deriving anything; make sure the contradiction uses the assumption; prefer a direct or contrapositive proof when the contradiction is only cosmetic.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
