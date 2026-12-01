---
name: Adversarial Review
slug: adversarial-review
version: 1.0.0
applicable_domains: [review, referee, error, gap]
tool_requirements: []
permissions: []
---

# Adversarial Review

## Recommended workflow
Check quantifier order, hidden assumptions, circularity, misapplied theorems, illegal interchanges, division by zero, edge cases and statement substitution; every issue needs a location, evidence and a required repair; PASS only with no CRITICAL/MAJOR issue.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
