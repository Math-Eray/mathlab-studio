# Import report (seed v1)

- Sources audited (actually read): 9 of 9
- Records extracted: 1345 (mathlib4 422, kbr-math-research 886, math-rsi 31, continual-graph-memory 4, danus 2)
- Duplicates removed within the run: 9
- Imported (new): 0; new versions: 0; unchanged (deduplicated on re-run): 1345
- Quarantined for benchmark isolation: 0
- Rejected: 4265 item(s) in 11 group(s)
- Formally verified theorems (re-checked here): 396
- Unverified research leads: 949
- Open-problem index: 5096 problems (SOLVED 3209, OPEN 1887); skipped categories {"API":387,"test":1475,"textbook":237}

## By domain

| Domain | Entries |
|---|---|
| logic | 888 |
| number-theory | 252 |
| algebra | 86 |
| combinatorics | 79 |
| graph-theory | 25 |
| formal-methods | 10 |
| general | 4 |
| analysis | 1 |

## By status

| Status | Entries |
|---|---|
| FORMALLY_VERIFIED | 396 |
| UNVERIFIED | 949 |

## Rejections

| Source | Item | Count | Reason |
|---|---|---|---|
| research-math-agent | entire repository | 1 | No LICENSE file in the repository (the README shows an MIT badge whose link target does not exist). Without a licence grant, no content is imported; its listed datasets have their own licences and are not in the repository. |
| kbr-math-research | claims | 4048 | route-specific step of one proof attempt (not transferable) |
| kbr-math-research | claims | 184 | context item, not a result |
| kbr-math-research | claims | 17 | retracted by the source |
| continual-graph-memory | problems/ (IMO-ProofBench, FirstProofBench, Erdős, ADE) and experiment answers | 1 | benchmark problems, answers and proof traces — excluded for benchmark isolation |
| continual-graph-memory | 13 manuscripts (PDF/Markdown) | 1 | not parsed: no verified extraction path; would need independent review |
| danus | examples/project/fact_graph (2 facts) | 1 | hand-authored illustrative sample, explicitly not verifier-accepted; also overlaps MathLab eval problem intro-01 (sum of the first n integers) |
| leandojo | LeanDojo Benchmark / Benchmark 4 (Zenodo) | 1 | evaluation datasets — not downloaded, excluded for benchmark isolation |
| kbr-math-research | research/references (third-party papers and extracted text) | 1 | third-party material keeps its own rights; not imported |
| dedup | duplicate records within this run | 9 | same source key seen more than once (kept the first) |
| research-math-agent | open-problem index | 1 | no licence grant and no problem data in the repository; nothing indexed from it |
