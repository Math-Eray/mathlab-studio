#!/bin/sh
# MathLab Benchmark Arena — baseline matrix with REAL models (run on your Mac, where the CLIs are signed in).
#
#   sh packages/mathlab/scripts/arena.sh <suite> <max-calls-per-run> [--yes]
#
# Runs, on the same problems and with the same hard call limit each:
#   A   single model, direct answer
#   B   single model + Lean feedback (tool-augmented)
#   C1  fixed multi-model pipeline, MathLab 1.0 policy (parallel solvers, triple final review, v1-linear)
#   C2  MathLab 2.0 policy (escalate, Claude final review, best-first search: local repair + alternatives)
# then paired comparisons (McNemar exact + paired bootstrap) of C2 against A, B and C1.
# Use dev/validation suites (e.g. `dev`, `validation`, `minif2f-dev-smoke`, `minif2f-dev`). The held-out
# `minif2f-test` is refused here on purpose: run it once, at the end, with `npm run mathlab:eval -- ... --final-test`.
set -e
SUITE="$1"; MAX="$2"; YES="$3"
if [ -z "$SUITE" ] || [ -z "$MAX" ]; then echo "usage: arena.sh <suite> <max-calls-per-run> [--yes]"; exit 2; fi
case "$SUITE" in *test*) echo "Refusing: '$SUITE' looks like a held-out test suite."; exit 2;; esac
echo "Suite $SUITE: 4 runs, at most $MAX model calls each (≤ $((4 * MAX)) calls on your subscriptions)."
if [ "$YES" != "--yes" ]; then echo "Nothing was called. Re-run with --yes to start."; exit 2; fi
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$ROOT"
OUT="${MATHLAB_HOME:-$HOME/.mathlab}/eval/arena-$(date +%Y%m%d-%H%M%S)-$SUITE"; mkdir -p "$OUT"
run() { tag="$1"; shift; npm run -s mathlab:eval -- --real --yes --max-calls "$MAX" --suite "$SUITE" --out "$OUT/$tag" "$@"; }
run A  --config A
run B  --config B
run C1 --config C --solver-strategy parallel --final-reviewers triple --search-policy v1-linear
run C2 --config C --solver-strategy escalate --final-reviewers final:claude --search-policy best-first
res() { ls -d "$OUT/$1"/*/ | head -1; }
for base in A B C1; do
  echo; echo "=== C2 vs $base ==="
  npm run -s mathlab:eval -- --paired "$(res "$base")results.json" "$(res C2)results.json" | tee "$OUT/paired-C2-vs-$base.md"
done
echo; echo "All results and paired reports: $OUT"
