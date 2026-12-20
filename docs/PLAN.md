# Resume website with Proof of Visit: project plan

*4 December 2026*

## 1. Goal

A one-page resume site in English and French, aimed mainly at recruiters and secondarily at freelance clients. Connecting a wallet changes the site's personality and lets the visitor claim a free, non-transferable NFT called **Proof of Visit**.

**Principles**
- The whole resume is readable without a wallet.
- Claiming costs the visitor nothing.
- Connecting feels safe: the site says what it reads and what it asks the visitor to sign.

## 2. Scope

### Page sections, in order
1. Header: section links, EN/FR toggle, connect button
2. Hero: photo, name, title, short pitch, contact and LinkedIn buttons
3. Experience
4. Technical expertise
5. GitHub: stats from the GitHub API
6. Education, languages, interests
7. Proof of Visit: explanation and claim panel
8. Contact form
9. Footer: LinkedIn, privacy note, wallet library notice

No phone number and no public email address. Everything in the current resume can be published.

### Not in the first version
Blog, case study pages, admin back office, other NFT features.

## 3. The two states

| | Visitor (default) | Wallet connected |
|---|---|---|
| Tone | Clean, calm, editorial | Terminal, animated |
| Background | `#F6F4EE` | `#0A0F0C` |
| Text | `#1D241F` | `#E3F2E8` |
| Muted text | `#5F665F` | `#84998B` |
| Accent | `#1F6B4A` | `#4ADE80` |
| Text on accent | `#FFFFFF` | `#07130B` |
| Photo | Normal | Pixelated |
| Claim panel | Invites to connect | Claim available |

- Both states show the same information.
- The transition is short (under 2 seconds) and skippable.
- Disconnecting returns to the default state.
- On reload with a wallet already connected, the terminal state applies without replaying the intro.
- With "reduced motion" enabled, there is no typing or glitch animation.

## 4. Technical choices

| Area | Choice |
|---|---|
| Front end | Next.js (App Router), TypeScript |
| Languages | `next-intl`, routes `/en` and `/fr` |
| Wallets | Reown AppKit 2.x with its wagmi adapter, wagmi 3, viem |
| Chains | Any EVM chain, through one chain registry. First: Spicy (88882) and Base Sepolia (84532). Later: Chiliz Chain (88888) and Base (8453) |
| Contracts | Solidity, Foundry, OpenZeppelin |
| Rate limit storage | External store such as Redis |
| Contact form | Server route and an email provider |
| Hosting | Vercel; rate limits and nonces in Upstash Redis |

**Why AppKit:** RainbowKit 2.2.11 requires wagmi 2. `@reown/appkit-adapter-wagmi` 2.0.0, published 16 November 2026, accepts wagmi 3. Reown's docs still described wagmi 3 support as beta when checked, so test it early (step 3).

- A Reown project ID is required.
- wagmi 3 treats connector SDKs as optional peer dependencies: install `@wagmi/connectors` and what the adapter asks for. It also needs a recent viem (2.55.13 or later).
- **Licence:** Reown Community License, not open source in the usual sense. A commercial licence is required above 500 monthly active users or 2.5 million monthly RPC calls. It also requires the notice "Portions © 2025 Reown, Inc. All Rights Reserved", a copy of the licence and Reown branding. Read it before launch.
- **Fallback:** a custom connect modal built on wagmi 3 hooks, with browser wallets only or with WalletConnect for mobile. WalletConnect has a similar licence with the same thresholds.

**Personality and rendering (5 December 2026).** The root layout reads the wagmi cookie from the request headers and renders `data-mode` in the first HTML, so a reload while connected never flashes the editorial personality. Reading a request header makes `/en`, `/fr` and the 404 render per request instead of being cached at the edge; accepted for a one-page resume whose personality is per visitor, and cheaper than a second cookie parser in a blocking script that has to run before hydration. Revisit if the per-request render ever becomes expensive.

## 5. Smart contract: `ProofOfVisit`

- ERC-721, non-transferable, following ERC-5192 (`locked` returns `true`).
- Transfers and approvals have no effect on ownership: any transfer reverts.
- One token per wallet **per chain**. A visitor can claim once on each chain the site supports.
- No supply limit.
- **The day's mint cap is enforced by the contract itself** (14 December 2026). The admin sets a maximum of mints per UTC day with `setDailyCap`; `mint` refuses past it with `DailyCapExceeded`. The cap starts at 0, so a fresh deployment mints nothing until the admin opens claims, and 0 doubles as the emergency brake while a leaked relayer key is rotated: the key's damage is bounded by the cap and stopped by `setDailyCap(0)`. `dailyCap()` and `mintsToday()` publish the state the claim flow reads; the server keeps its own count and stops offering claims before the contract would refuse.
- Same image and metadata for everyone, pinned on IPFS.
- Only an address with the minter role can mint. A separate admin address manages roles.
- **Any EVM chain.** The contract has no chain-specific code. It is compiled once, with one `evm_version` that every target chain supports, so the same bytecode runs everywhere.
- **Deployed with Foundry** (`forge script`, keystore account, `--verify`). Each chain has its own address, recorded in `contracts/deployments/<chainId>.json`, the single source of truth for the site. Adding a chain is configuration only: an RPC and a verifier entry in `foundry.toml`, a deployment, its JSON file, and the chain id in the site's environment. `contracts/README.md` holds the checklist.
- **Testing comes first:**
  - unit tests of every function, revert, event and custom error, with 100% line and branch coverage of `src/`;
  - fuzz tests of every external function and handler-based invariant tests (at most one token per holder, owners never change after mint, `locked` always true, only the minter mints);
  - fork tests that deploy and mint on each target chain's state;
  - tests of the deployment scripts themselves;
  - Slither, a coverage gate and gas snapshots in CI, and a mutation-testing run before the first deployment.

## 6. Gasless claim

1. The visitor connects and picks Chiliz or Base.
2. The wallet switches to that chain if needed.
3. The server issues a single-use nonce.
4. The visitor signs an EIP-712 message: wallet, nonce, deadline, with chain ID and contract in the domain.
5. The server checks the signature (viem `verifyTypedData` on a public client, to cover smart wallets), the nonce, the deadline, the rate limits and whether the wallet already holds the token.
6. The relayer wallet sends the mint transaction and pays the gas.
7. The page shows pending, then success with a link to the explorer.

### Abuse protection (starting values, to adjust)
- 3 claim requests per IP per hour
- 1 pending claim per wallet and chain
- 100 mints per chain per day — the same cap the contract enforces (`setDailyCap`, counted per UTC day); the server stops offering claims first, the contract is the last word
- A bot check such as Cloudflare Turnstile before signing
- Relayer wallet holds a small balance and only the minter role
- Alert when the balance is low
- Relayer transactions are queued to avoid nonce collisions

### States to handle
Not connected, wrong network, ready, waiting for signature, signature rejected, minting, claimed, already claimed, rate limited, daily cap reached, error.

## 7. GitHub section

Account: [FritzDev](https://github.com/FritzDev). On 4 December 2026 the profile page showed two public repositories: `PepperFighter` (Solidity) and `etoile-gym` (TypeScript). The resume site and the `ProofOfVisit` contract will be public too, and one or two more repositories will follow.

- List public repositories automatically (forks excluded), with a small config to hide or order them, so new ones appear without a code change.
- Design for 2 to 6 repositories.
- Fetched on the server with a read-only token, never from the browser.
- Cached and refreshed every few hours.
- Candidate content: public repositories, main languages, contribution calendar (GraphQL API), pinned projects.
- Fallback if GitHub is unavailable: hide the numbers, keep the profile link.
- Private work does not appear as repositories. Check that the public profile shows enough before building this section.

### Rules for the public code
- No secrets in the code or the git history: relayer key, GitHub token, email provider key, Redis credentials. Commit only a `.env.example`, from the first commit.
- No phone number or personal email in the code, content files or assets, including resume source files.
- Keep the contact form's destination address in an environment variable.
- Restrict the Reown project ID to the site's domains.
- Assume rate limit logic is readable by anyone: every check is enforced on the server and in the contract.
- Add a README with the architecture, setup steps and deployed contract addresses.
- Turn on GitHub secret scanning and push protection.

## 8. Contact form and privacy

- Fields: name, email, reason (job, freelance, other), message.
- Server-side validation, honeypot field, rate limit.
- Privacy note covering form data, wallet addresses and IP-based rate limiting.
- Check whether a French legal notice is required, especially if the site promotes freelance work.
- **Launch blocker (step 7):** the privacy policy and the legal notice name the contact form as the only way to reach the publisher and to use GDPR rights. Until step 6 delivers messages for real (`submitContact` in `web/src/lib/contact.ts` is a stub that drops them), the site must not go live.
- Both pages state what a plain visit sends to third parties (the wallet library contacts Reown and Coinbase on every page) and how long the claim record is kept. Change the copy in the same commit as any change to either behaviour.

## 9. Steps

| Step | Work | Done when |
|---|---|---|
| 1 | Design prototype in Claude Design | Both states approved, desktop and mobile |
| 2 | Next.js site with content and EN/FR | Resume complete in both languages |
| 3 | AppKit and state switch | Connect and disconnect work on mobile and desktop |
| 4 | Contract, full test suite, Foundry deployment scripts, testnet deployment | Tests and analysis pass in CI, deployed and verified on Spicy and Base Sepolia |
| 5 | Claim API and relayer | Full claim works on both testnets |
| 6 | GitHub section and contact form | Real data shown, message received |
| 7 | Mainnet and launch | Contracts verified, relayer funded, domain live |

## 10. Decisions and open items

### Decided (4 December 2026)
- [x] One repository, `FritzDev/web3-resume`, with `web/` and `contracts/`. Public from the first commit.
- [x] Hosting: Vercel. Rate limits and nonces: Upstash Redis. Domain still to choose.
- [x] Chains: any EVM chain through a registry. Spicy and Base Sepolia first; Chiliz Chain and Base mainnet later, added the same way. Per-chain contract addresses, no CREATE2.
- [x] No "preview terminal mode" button: terminal mode only after a real wallet connection.
- [x] Work is split into GitHub issues by milestone (steps 2 to 7) and run with fritz-factory. Manual tasks carry the `agent:skip` label.

### Decided (14 December 2026)
- [x] The daily mint cap is enforced on-chain, not only on the server: an admin-set maximum per UTC day in `ProofOfVisit` (0 pauses minting), because the rule that every abuse check is also in the contract demands it and the cap can be. A leaked relayer key can then mint at most the cap per day, and `setDailyCap(0)` stops it outright; the server stays the first line, stopping claims before the contract would refuse. The per-IP and pending-claim limits stay server-only: no IP or request reaches the chain.

### Decided (19 December 2026)
- [x] The relayer's low-balance alert goes to a webhook (`RELAYER_ALERT_WEBHOOK_URL`), at most once an hour per chain, not to the contact form's email provider: the alert must keep working while the contact form is unconfigured or its provider is down. Below `RELAYER_MIN_BALANCE` (native units, default 0.01) claims end in `error`.
- [x] A mint is settled by the status endpoint: the first poll that sees a final state frees the wallet's pending lock, and a reverted or dropped mint gives its unit of the day's count back. A transaction stuck in the pool for 90 s is replaced at a 25% higher fee, at most twice.

### Still open
- [ ] Domain
- [ ] Whether to count private contributions
- [ ] Photo
- [ ] NFT artwork
- [ ] Confirm one claim per wallet per chain, not one in total
- [ ] Target launch date
