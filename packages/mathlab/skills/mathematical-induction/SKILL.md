---
name: Mathematical Induction
slug: mathematical-induction
version: 1.0.0
applicable_domains: [induction, recursive, recurrence]
tool_requirements: []
permissions: []
---

# Mathematical Induction

## Recommended workflow
State the exact predicate P(n) and its domain; prove the base case(s) actually needed by the step; in the step use only P(k) (or P(j) for j ≤ k with strong induction) and the definition; when the step fails, strengthen the hypothesis explicitly rather than smuggling assumptions.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
