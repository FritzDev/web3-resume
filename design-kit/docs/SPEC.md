# Implementation spec

What the approved prototype does, precisely enough to rebuild it in Next.js. When this file and the prototype disagree, the prototype (`prototype/index.html`) wins for look and feel, and this file wins for behaviour that must become real (wallet, contract, API).

---

## 1. Page structure

One scrolling page. Section ids are used by the nav and must stay stable:

| # | Section | id | Terminal heading (typed on scroll) |
|---|---|---|---|
| – | Header (sticky) | – | `fg@resume:~$` |
| – | Hero | `top` | `$ whoami`, `$ cat role.txt`, `$ cat about.md`, `$ echo $LOCATION` |
| 01 | Experience | `experience` | `$ cd ~/experience` |
| 02 | Technical expertise | `expertise` | `$ cd ~/expertise` (FR: `~/competences`) |
| 03 | GitHub | `github` | `$ cd ~/github` |
| 04 | Education, languages & interests | `education` | `$ cd ~/education` (FR: `~/formation`) |
| 05 | Proof of Visit | `proof-of-visit` | `$ cd ~/proof-of-visit` |
| 06 | Contact | `contact` | `$ ./contact --me` |
| – | Footer | – | – |

Never render a phone number or an email address anywhere.

## 2. Two personalities

A single attribute on the root switches everything: `data-mode="default" | "terminal"`.

- **default**: editorial. Newsreader (headings), Inter (body), generous spacing, rounded shapes.
- **terminal** (wallet connected): JetBrains Mono everywhere, square corners, faint scanlines, prompt-style headings, pixel portrait.
- Same content in both. Only the presentation changes.
- Tokens live in `design/tokens.css` / `design/tokens.json`. The terminal block only overrides values.
- Fonts: load with `next/font/google` (`Inter`, `Newsreader`, `JetBrains_Mono`, subsets `latin` + `latin-ext` for French accents) and map them to `--font-display`, `--font-body`, `--font-mono`.

## 3. Wallet connection flow (hero states)

```
default ──Connect──▶ modal ──pick wallet──▶ connecting ──approved──▶ boot (1.15 s) ──▶ connected (terminal)
                       ▲  │                      │                    └─Skip──────────▶ connected
                       │  └─close──▶ default     └─rejected──▶ declined ──Try again──▶ connecting
connected ──Disconnect──▶ default
```

- Real site: Reown AppKit modal (wagmi adapter) replaces the mocked modal. Keep the note "Connecting only reads your wallet address. No transaction, no fees." visible near the button (in the header on desktop, in the menu sheet on mobile).
- Connected header shows: network, shortened address (`0x7a3F…91cB` format), and an account menu (status, address, network, access "read-only", Copy address, Disconnect).
- **Boot sequence**: 5 lines appear every 200 ms, progress bar, Skip button; total 1.15 s. Then the hero enters (~0.7 s). The whole transition stays under 2 s.
- **Pixel portrait**: three stacked images (sharp grayscale → 80×100 grid → 40×50 grid), each hidden in turn by a step animation (0.2 s, 0.42 s), plus a green scan sweep (0.52 s). Generate the two pixel images from the real photo with `scripts/pixelate.py`.
- **Name typing**: `max-width` 0 → 16ch, `steps(16)`, 0.56 s, fill `backwards` so the final width is natural.
- Disconnecting resets Proof of Visit state.

## 4. Proof of Visit

Free, non-transferable (soulbound) NFT; one per wallet **per chain**; same image for everyone; chains: **Chiliz Chain** and **Base**. The visitor signs a message; the server relays the mint and pays gas. The chains are configuration, not copy: the site offers the ids in `NEXT_PUBLIC_POV_CHAIN_IDS` (each with a `contracts/deployments/<chainId>.json`) and fills the `{chains}` placeholder in `content/*.json` and its own messages with their names at render time. The names above are the design preview, shown only when no chain is configured.

### Claim card states

| State | Shown when | Primary action |
|---|---|---|
| `disconnected` | no wallet | Connect wallet (opens modal) |
| `wrong` | wallet chain ≠ selected chain | Switch to {chain} |
| `ready` | correct chain, not claimed | Claim for free |
| `signing` | waiting for `signMessage` | Cancel |
| `rejected` | user rejected signature | Try again |
| `minting` | relayer tx pending | – (shows tx hash + explorer link) |
| `claimed` | tx confirmed | View on Chiliscan / Basescan |
| `already` | wallet already holds token on this chain | Claim on the other chain instead |
| `rate` | HTTP 429 from claim API | disabled "Try again in 30 s" |
| `daily` | global daily quota reached | disabled |
| `error` | anything else | Retry |

- Chain selector is visible in `wrong`, `ready`, `rejected`, `already`, `rate`, `daily`, `error`.
- Copy must always say it is free and that the user only signs a message.
- Explorers: `https://chiliscan.com`, `https://basescan.org`.

### Suggested backend shape (not designed, to decide)
- `POST /api/pov/claim { chainId, address, signature, nonce }` → `{ txHash }` or `{ error: 'already_claimed' | 'rate_limited' | 'daily_limit' | ... }`.
- Nonce endpoint + EIP-191 (or EIP-712) message; verify server-side; per-IP and per-address rate limits; daily quota.
- Contract: ERC-721 with transfers disabled (ERC-5192 style), `mint` restricted to the relayer, `balanceOf(addr) == 0` check per chain.
- Artwork: `assets/pov-nft.svg` / `.png`; example metadata in `nft/metadata.example.json`.

## 5. GitHub section

- Username `FritzDev`. Real data from the GitHub API at build time or with ISR (avoid client-side rate limits).
- Main languages bar + list, contribution calendar (53 × 7, 5 levels), repository cards.
- Cards: 2 or 4 repos → 2 columns; 3, 5 or 6 → 3 columns; 2 columns under 1000 px; 1 column on phones.
- Website and contract cards link to their source code. Never invent descriptions: show the GitHub description or nothing.
- In the prototype every number is sample data and labelled as such.

## 6. Contact form

Fields: name, email, reason (`job` | `freelance` | `other`, as pill radio buttons), message. All required.
States: `idle` → `sending` (inputs disabled, spinner) → `success` (panel with "Send another message") or `error` (inline alert that suggests LinkedIn, form kept).
Add server validation, spam protection (honeypot or Turnstile) and rate limiting.

## 7. Motion

All scroll effects use **CSS scroll-driven animations** (`animation-timeline: view()` / `scroll()`), wrapped in `@supports (animation-timeline: view())`. Browsers without support show the final static layout. No JavaScript is needed.

| Where | Effect | Timeline / range |
|---|---|---|
| Experience rail | accent line fills as you read; glowing head dot travels down (block cursor in terminal) | `view-timeline: --xp` with inset `45% 50%` (a line just above mid-screen), `cover 0–100%` |
| Experience role dots | light up when the role crosses that line | `--role`, `cover 0–4%` |
| Experience company name | sticky while its roles scroll | `position: sticky` |
| Headings (default) | left-to-right wipe | `view()`, `entry 10–90%` |
| Cards, bullets, tags, fields | rise in (default) / print top-to-bottom in 6 steps (terminal) | `view()`, `entry 0–80%` (terminal: `entry 45%` → `cover 35%`) |
| Terminal headings | command types itself, erases when scrolling back | `max-width` 0 → `n ch`, `steps(n)`, `entry 30%` → `cover 30%`, fill `backwards` |
| Language bar | segments grow | `entry 20%` → `cover 45%` |
| Contribution calendar | fills column by column | named `--cal` on the panel; each cell offset by `--w` (week index) |
| PoV artwork | tilts in | `entry 0%` → `cover 45%` |
| Hero photo | slow parallax | `scroll()`, `0–700px` |

**Reduced motion**: `prefers-reduced-motion: reduce` (and the prototype's toggle) disable every animation and transition, skip the boot sequence, and hide the travelling dot. Base styles are always the final state, so nothing is hidden.

## 8. Accessibility

- Real `<button>`, `<a href>`, `<input>` + `<label>`; radio pills are real radios.
- Touch targets ≥ 44 px. Text contrast ≥ 4.5:1 in both modes (palette checked).
- The modal is `role="dialog" aria-modal="true"`: in the real app, trap focus and close on Escape (AppKit does this).
- Live regions: claim card `aria-live="polite"`, alerts with `role="alert"`, boot sequence `role="status"`.
- Pixel portrait has its own alt text; decorative layers are `aria-hidden`.
- `lang` follows the EN/FR toggle.

## 9. i18n

EN/FR copy in `content/en.json` and `content/fr.json`. Suggested: `next-intl` with `/en` and `/fr` routes, plus the header toggle. Terminal paths stay ASCII (`competences`, `formation`).

## 10. Open items (decide before launch)

- [ ] Real photo (4:5), then run `scripts/pixelate.py`.
- [ ] Final names of the resume website repo and the Proof of Visit contract repo.
- [ ] Privacy note in the footer is a **draft**. Confirm it matches what the site really does (cookies, analytics, address storage, form data).
- [ ] Daily limit: decide the quota and whether to show the reset time.
- [ ] Rate-limit window (copy says 30 s).
- [ ] Contract addresses and explorer links per chain; NFT image hosting (IPFS or own domain).
- [ ] Contact form delivery (email service, CRM…).
- [ ] Reown project id; keep the "Portions © 2025 Reown, Inc. All Rights Reserved" line in the footer.
