---
name: Number Theory
slug: number-theory
version: 1.0.0
applicable_domains: [number theory, divisibility, primes, congruences, diophantine]
tool_requirements: [sympy.run]
permissions: []
---

# Number Theory

## Recommended workflow
Reduce modulo small primes and prime powers first; look for parity, gcd and valuation (v_p) arguments; check small cases exhaustively with exact integer arithmetic; distinguish 'for all n' from 'for infinitely many n'; when using Fermat/Euler/CRT state the coprimality hypotheses explicitly.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
