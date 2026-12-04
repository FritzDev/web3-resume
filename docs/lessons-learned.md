# Lessons learned

Mistakes worth not repeating, added by the agents (and reviewed in their PRs). One entry each: what happened, and the rule that avoids it.

**L1 — Regex capture groups are optional under noUncheckedIndexedAccess.** `match[1]` has type `string | undefined`, so feeding it straight to `Number()` or a regex test fails `pnpm typecheck` even after a null check on the match. Read the group with `match[1] ?? ""` before using it.
