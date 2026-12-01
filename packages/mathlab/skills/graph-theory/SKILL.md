---
name: Graph Theory
slug: graph-theory
version: 1.0.0
applicable_domains: [graph, vertex, edge, coloring, tree, planar]
tool_requirements: []
permissions: []
---

# Graph Theory

## Recommended workflow
Fix conventions (simple/multigraph, directed, loops) before proving; handle disconnected graphs and isolated vertices; induction on vertices/edges must remove an element of the right kind and keep the hypothesis class closed; check small graphs (K_n, C_n, P_n, K_{m,n}) as test cases.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
