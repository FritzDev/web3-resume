#!/usr/bin/env bash
# Fails unless `forge coverage` reports every line and branch of src/ covered.
# Run from contracts/. CI runs this exact script.
set -euo pipefail

report="$(mktemp "${TMPDIR:-/tmp}/pov-coverage.XXXXXX")"
trap 'rm -f "$report"' EXIT

# Tests and scripts stay out of the measurement: the bar is the contract's own
# code, and the deployment check is exercised by its own tests instead.
forge coverage --exclude-tests --report lcov --report-file "$report"

# Sum only the src/ files (the LCOV report also holds script/ entries).
awk -F: '
  /^SF:/ { in_src = ($2 ~ /^src\//); if (in_src) files++; next }
  !in_src { next }
  /^LF:/ { lines += $2 }
  /^LH:/ { lines_hit += $2 }
  /^BRF:/ { branches += $2; branch_records++ }
  /^BRH:/ { branches_hit += $2 }
  END {
    if (files == 0 || lines == 0) {
      print "coverage gate: the report has no measured src/ line" > "/dev/stderr"
      exit 2
    }
    # No BRF record, or a zero count, means the branch bar would pass without
    # a measurement behind it: the contract has branches, so this is a broken
    # report, not a contract without branches.
    if (branch_records == 0 || branches == 0) {
      print "coverage gate: the report has no measured src/ branch" > "/dev/stderr"
      exit 2
    }
    printf "coverage gate: %d/%d lines and %d/%d branches in src/\n", \
      lines_hit, lines, branches_hit, branches
    if (lines_hit != lines || branches_hit != branches) {
      print "coverage gate: src/ must be 100% lines and 100% branches" > "/dev/stderr"
      exit 1
    }
  }
' "$report"
