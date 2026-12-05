# Lessons learned

Mistakes worth not repeating, added by the agents (and reviewed in their PRs). One entry each: what happened, and the rule that avoids it.

**L1 — Regex capture groups are optional under noUncheckedIndexedAccess.** `match[1]` has type `string | undefined`, so feeding it straight to `Number()` or a regex test fails `pnpm typecheck` even after a null check on the match. Read the group with `match[1] ?? ""` before using it.

**L2 — A new regression test has to fail on the old code, and see the failure happen.** The e2e check that the button fits the card compared it with `card.clientWidth` (the padding box), so it stayed green while the button overflowed; a StrictMode test read `data-mode` from a MutationObserver, which only reports the settled value, so a real flash went unseen; and tests that clicked after an adoption passed on the broken gate because they never reproduced the condition it needs. A computed-style check can also read a value a more specific rule overrides, as the `.t-name` font test did while `.hero h1` won; assert the element the user sees and the rule that should win. Measure what the bug breaks, record the write rather than the result, reproduce the exact sequence, and run the test against the unfixed code before trusting it.

**L3 — `pnpm add` writes caret ranges; this repo pins exact versions.** Adding the test dependencies left `^10.4.2`, `^16.3.3` and `^31.0.1` in `web/package.json` while every other dependency is pinned, and jsdom 31 silently raised the Node floor to 24.15. After any `pnpm add`, pin the specifier by hand and check the new package's `engines` against `.nvmrc`.

**L4 — pnpm 12 reads `allowBuilds`, not `onlyBuiltDependencies`.** The workspace pinned pnpm 12 but still used the old `onlyBuiltDependencies` field, so adding next-intl failed with `ERR_PNPM_IGNORED_BUILDS` for `@swc/core` and `@parcel/watcher` even after listing them there. When a new dependency has a build script, add it to `allowBuilds` in `pnpm-workspace.yaml` (and keep the existing entries).

**L5 — Keep verbatim copies out of the formatter, and only those files.** `pnpm format` reflowed `web/messages/{en,fr}.json` (arrays of numbers included), so the copies stopped being byte-identical to the kit and the verbatim test failed. Exclude exactly those two files in Biome's `files.includes`, not the whole `messages/` directory: the hand-written `messages/site/*.json` still need formatting and linting.

**L6 — CSS scroll-animation properties are missing from TypeScript's DOM types.** An e2e check reading `style.animationTimeline` fails `pnpm typecheck` even though Chromium implements it. Read the computed value with `getPropertyValue("animation-timeline")` instead of reaching for a cast that hides what the browser returned.
