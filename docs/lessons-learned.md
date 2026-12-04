# Lessons learned

Mistakes worth not repeating, added by the agents (and reviewed in their PRs). One entry each: what happened, and the rule that avoids it.

**L1 — Regex capture groups are optional under noUncheckedIndexedAccess.** `match[1]` has type `string | undefined`, so feeding it straight to `Number()` or a regex test fails `pnpm typecheck` even after a null check on the match. Read the group with `match[1] ?? ""` before using it.

**L2 — A new regression test has to fail on the old code.** The e2e check that the button fits the card compared it with `card.clientWidth`, which includes padding, so it stayed green while the button overflowed into that padding; only running it against the unfixed CSS showed it could not fail. Measure the box the bug actually breaks (content box, not padding box) and confirm the test fails before the fix.
