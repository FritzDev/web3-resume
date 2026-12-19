# CLAUDE.md — resume website

Personal resume site for François Grignon (Backend & Blockchain Engineer). Audience: recruiters first, freelance clients second. Everything must be readable without a crypto wallet. Connecting a wallet switches the site to a terminal personality and lets the visitor claim a free, soulbound **Proof of Visit** NFT.

This repository is **public**. Work comes from GitHub issues, run by fritz-factory milestone by milestone.

## Layout
- `web/` — Next.js (App Router) site, TypeScript. Created by the scaffold issue.
- `contracts/` — Foundry project for the `ProofOfVisit` contract. Created by the Foundry issue.
- `design-kit/` — the approved design: prototype, spec, tokens, copy, assets. Read it, don't edit it (except to fix a mistake in it, said in the PR).
- `docs/PLAN.md` — the project plan and its decisions.

## Commands
Run from the repository root. Node 24.15 or newer (`.nvmrc`) and the pnpm version pinned in `package.json` are required; jsdom (the component tests' DOM) has no build for older 24.x releases.

| Command | What it does |
|---|---|
| `pnpm install` | Install the workspace dependencies |
| `pnpm dev` | Next.js dev server for `web/` |
| `pnpm check` | Biome format and lint check |
| `pnpm format` | Biome, writing fixes |
| `pnpm lint` | Biome lint only |
| `pnpm typecheck` | Generate Next.js types, then `tsc --noEmit` |
| `pnpm test` | Vitest unit tests |
| `pnpm test:integration` | The relayer against the compiled `ProofOfVisit` on Anvil, through the claim and status routes. Needs `anvil` on the PATH and `forge build` run in `contracts/` first; CI runs it in its own job and fails if either is missing, locally it skips with a note |
| `pnpm build` | Production build of `web/` |
| `pnpm start` | Serve the production build |
| `pnpm test:e2e` | Playwright at desktop 1280 px, tablet 900 px and phone 360 px. It builds and starts the app on port 3100 (set `PLAYWRIGHT_PORT` when another server holds it, e.g. `PLAYWRIGHT_PORT=3101`); install Chromium once with `pnpm -C web exec playwright install chromium`. Its chains and fake contracts come from `web/e2e/fixtures/deployments/` (through `POV_DEPLOYMENTS_DIR`), and the claim-flow tests mock the wallet signature, Turnstile and the claim API |

Copy `.env.example` to `web/.env.local` (ignored) and fill only what you need. Every variable is optional for `pnpm dev`, but `pnpm build` and `pnpm start` need `SITE_URL` (or a Vercel deployment host) because a production build and the server-side routes refuse to guess the site's public origin, and a production build also needs `NEXT_PUBLIC_REOWN_PROJECT_ID` (public, not a secret) so the wallet is not shipped disabled; `web/src/lib/env.ts` validates them on the server. Never print or commit a value.

### Contracts

Install Foundry 1.10.0 (`foundryup --install v1.10.0`) and the pinned dependencies (`git submodule update --init` from the repository root), then run these from `contracts/`. `contracts/README.md` has the deployment format, the gates CI enforces and the "Add a chain" checklist.

| Command | What it does |
|---|---|
| `forge build` | Compile with the pinned solc and EVM version |
| `forge build --sizes` | Compile and show contract size margins; fails above 24 KB |
| `forge test -vvv` | Unit, fuzz, invariant and deployment checks |
| `FOUNDRY_PROFILE=invariant forge test --match-contract ProofOfVisitInvariantTest` | The invariant suite at the CI profile's runs and depth |
| `FOUNDRY_PROFILE=ci-deep forge test --match-contract ProofOfVisitInvariantTest` | A deeper local invariant soak, documented for local runs |
| `NEXT_PUBLIC_POV_CHAIN_IDS=… RPC_URL_<chainId>=… forge test --match-contract ProofOfVisitForkTest` | Deploy and claim on forks of the configured chains; skips with a message when no RPC is set |
| `./scripts/check-coverage.sh` | Fail unless `src/` is 100% lines and branches |
| `forge snapshot --check --no-match-test "^(testFuzz\|invariant)" --no-match-contract "DeploymentsTest\|ProofOfVisitForkTest\|.*ScriptTest"` | Fail if a contract test's gas differs from `.gas-snapshot` (the same command without `--check` rewrites it) |
| `.venv/bin/slither .` | Static analysis at medium and above (pinned in `slither.config.json`) |
| `forge fmt --check` | Formatting check (`forge fmt` writes the fixes) |
| `forge script script/CheckDeployments.s.sol:CheckDeployments` | Validate every file in `deployments/` |
| `forge config --json` | Resolved config, including the four chain aliases |

## Source of truth
- Look and feel: `design-kit/prototype/index.html` (open it; use the Prototype controls panel). `design-kit/prototype/pov-states.html` shows the 11 claim states.
- Behaviour, states, motion: `design-kit/docs/SPEC.md`. When SPEC and the prototype disagree, the prototype wins for look and feel, SPEC wins for behaviour that must become real.
- Copy (EN/FR): `design-kit/content/*.json`. Do not invent experience, metrics, testimonials, projects or repo descriptions.
- Tokens and styles: `design-kit/design/tokens.css`, `design-kit/design/styles.css`. Reuse the CSS variables; do not hard-code colors.
- Scope, chains, claim flow, abuse limits: `docs/PLAN.md`.

## Stack
- Next.js (App Router), TypeScript, `next-intl` with `/en` and `/fr`.
- Wallet: Reown AppKit 2.x + wagmi 3 + viem.
- Chains: any EVM chain, through one registry. First Spicy (88882) and Base Sepolia (84532); Chiliz Chain (88888) and Base (8453) later. Contract addresses live in `contracts/deployments/<chainId>.json`; the site's chains are listed in `NEXT_PUBLIC_POV_CHAIN_IDS`.
- Contract: Solidity, Foundry (build, test and deploy), OpenZeppelin. Soulbound ERC-721 (ERC-5192), one per wallet per chain, minted by a relayer.
- Hosting: Vercel. Nonces and rate limits: Upstash Redis. Bot check: Cloudflare Turnstile. Email: Resend.
- Fonts via `next/font`: Inter, Newsreader, JetBrains Mono (latin + latin-ext).

## Rules
- Two personalities switched by `data-mode="default" | "terminal"` on the root; same content in both.
- Wallet → terminal transition under 2 s, skippable; disconnect restores default; reload while connected applies terminal mode without replaying the intro.
- Respect `prefers-reduced-motion` everywhere; base styles are the final state.
- Accessibility: real buttons/links/labels, 44 px targets, 4.5:1 contrast, `lang` follows the language.
- Keep the footer line "Portions © 2025 Reown, Inc. All Rights Reserved".
- Every abuse check is enforced on the server and in the contract; assume the code is read by attackers.
- No chain id, RPC URL or contract address hard-coded outside the chain registry and `contracts/deployments/`. Adding an EVM chain must never need a code change.
- Contract changes ship with their tests: unit, fuzz and invariant tests, 100% line and branch coverage of `contracts/src/`.

## Public code
- **Never** commit secrets: relayer key, GitHub token, Resend key, Upstash credentials, Turnstile secret. Only `.env.example` (names, empty values) is committed.
- **Never** put a phone number or a personal email address in code, content, assets or fixtures. The contact form's destination address lives in an environment variable.
- Tests use generated or obviously fake values (Anvil's well-known dev keys are fine in contract tests).
