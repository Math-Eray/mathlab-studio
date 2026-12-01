---
name: Citation Verification
slug: citation-verification
version: 1.0.0
applicable_domains: [citation, doi, bibtex, reference]
tool_requirements: []
permissions: []
---

# Citation Verification

## Recommended workflow
Every BibTeX entry needs a DOI or arXiv id that resolves (Crossref/arXiv) with a matching title; flag entries without identifiers as unverifiable; never fabricate bibliographic data.

## Safety restrictions
- Guidance only: a skill never grants tool, file or network permissions (the orchestrator decides which tools run).
- Never present computation or special cases as a general proof; never fabricate references.

## Output
Use the output schema of the node that loaded this skill.
