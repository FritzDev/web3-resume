#!/usr/bin/env bash
# Applies each Gambit mutant to its source file, runs `forge test`, restores
# the source, and prints the survivors. Run from contracts/.
# Usage: scripts/run-mutants.sh <gambit-outdir> <source-file>
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <gambit-outdir> <source-file>" >&2
  exit 2
fi
outdir="$1"
source="$2"
mutants="$outdir/mutants"
if [[ ! -d "$mutants" || ! -f "$source" ]]; then
  echo "need an existing $mutants directory and $source file" >&2
  exit 2
fi

backup="$(mktemp "${TMPDIR:-/tmp}/pov-mutant.XXXXXX")"
cp "$source" "$backup"
restore() { cp "$backup" "$source"; rm -f "$backup"; }
trap restore EXIT

survivors=0
total=0
while IFS= read -r mutant; do
  total=$((total + 1))
  cp "$mutant" "$source"
  if forge test >/dev/null 2>&1; then
    echo "survived: $mutant"
    survivors=$((survivors + 1))
  fi
done < <(find "$mutants" -type f -name '*.sol' | sort)

echo "$survivors of $total mutant(s) survived in $source"
