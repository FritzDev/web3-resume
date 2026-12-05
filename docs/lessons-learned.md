# Lessons learned

Mistakes worth not repeating, added by the agents (and reviewed in their PRs). One entry each: what happened, and the rule that avoids it.

**L1 — Regex capture groups are optional under noUncheckedIndexedAccess.** `match[1]` has type `string | undefined`, so feeding it straight to `Number()` or a regex test fails `pnpm typecheck` even after a null check on the match. Read the group with `match[1] ?? ""` before using it.

**L2 — A new regression test has to fail on the old code, and see the failure happen.** The e2e check that the button fits the card compared it with `card.clientWidth` (the padding box), so it stayed green while the button overflowed; a StrictMode test read `data-mode` from a MutationObserver, which only reports the settled value, so a real flash went unseen; and tests that clicked after an adoption passed on the broken gate because they never reproduced the condition it needs. Measure what the bug breaks, record the write rather than the result, reproduce the exact sequence, and run the test against the unfixed code before trusting it.

**L3 — `pnpm add` writes caret ranges; this repo pins exact versions.** Adding the test dependencies left `^10.4.2`, `^16.3.3` and `^31.0.1` in `web/package.json` while every other dependency is pinned, and jsdom 31 silently raised the Node floor to 24.15. After any `pnpm add`, pin the specifier by hand and check the new package's `engines` against `.nvmrc`.
