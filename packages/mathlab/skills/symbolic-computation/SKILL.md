---
name: Symbolic Computation
slug: symbolic-computation
version: 1.0.0
applicable_domains: [sympy, symbolic, identity, simplify, algebra]
tool_requirements: [sympy.run]
permissions: []
---

# Symbolic Computation

## Recommended workflow
Use exact rationals and symbolic integers (integer=True, positive=True) in SymPy; verify identities by simplify(lhs - rhs) == 0 and by random exact substitutions; remember that a symbolic check over a finite range is evidence, not proof, unless the identity is polynomial of bounded degree with enough sample points.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
