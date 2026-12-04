# Original design brief

Design my personal resume website as an interactive prototype.

## What to deliver
- A single scrolling page, responsive, shown on desktop and mobile.
- A standalone, clickable HTML prototype. Not a Next.js project: I will build the real app afterwards in Next.js with Claude Code.
- No real blockchain or API calls. Simulate the wallet, the claim, the GitHub data and the form.
- A small demo control, clearly separate from the site, to jump between all the states listed below.
- Colors, type sizes and spacing defined as CSS variables, so they can be reused in code.

## Audience
Mainly recruiters, also potential freelance clients. They must be able to read everything without a crypto wallet.

## Concept: two personalities
**1. Default state:** clean, clear, calm, editorial. Generous whitespace, very readable.

**2. Wallet connected:** the site changes personality, not just colors. Terminal style: monospace type, prompt-like section headings, a short boot sequence, typing and cursor effects, and my photo turns into a pixelated version with an animated transition.

Rules:
- Same information in both states, still easy to read.
- The transition lasts under 2 seconds and can be skipped.
- Disconnecting brings back the default state.
- Provide a reduced-motion version.
- Fonts must support French accents.

## Palette
| Role | Default | Connected |
|---|---|---|
| Background | #F6F4EE | #0A0F0C |
| Text | #1D241F | #E3F2E8 |
| Muted text | #5F665F | #84998B |
| Accent | #1F6B4A | #4ADE80 |
| Text on accent | #FFFFFF | #07130B |

## Sections, in order
1. Header: section links, EN/FR toggle, "Connect wallet" button
2. Hero: my photo (attached), name, title, pitch, "Contact me" and LinkedIn buttons
3. Experience
4. Technical expertise
5. GitHub (username FritzDev): profile link, main languages, contribution calendar and repository cards for PepperFighter (Solidity), etoile-gym (TypeScript), this resume website and its Proof of Visit contract (placeholder names for the last two). More will be added later, so the layout must work with 2 to 6 repositories. Link the website and contract cards to their source code. Use sample numbers, clearly marked as sample, and do not invent repository descriptions
6. Education, languages, interests
7. Proof of Visit
8. Contact form: name, email, reason (job, freelance, other), message, with sending, success and error states
9. Footer: LinkedIn, privacy note, and the line "Portions © 2025 Reown, Inc. All Rights Reserved"

Never show a phone number or an email address. Do not invent experience, metrics, testimonials or projects.

## Wallet connection
The real site will use Reown AppKit, so mock a wallet selection modal in that style (MetaMask, WalletConnect and others). Once connected, show the shortened address, the network and a disconnect option. Next to the button, say that connecting only reads the wallet address.

## Proof of Visit
A free NFT that shows a wallet visited my site. It is non-transferable, one per wallet per chain, with the same image for everyone. The visitor chooses Chiliz Chain or Base. They only sign a message; I pay the gas, and the interface must say it is free.

Please also propose the NFT artwork: square, matching the terminal style.

States to design:
- Not connected
- Wrong network, with a switch button
- Ready to claim
- Waiting for signature
- Signature rejected
- Minting
- Claimed, with token number and explorer link
- Already claimed
- Too many requests
- Daily limit reached
- Generic error, with retry

## Content
The full English and French copy now lives in `content/en.json` and `content/fr.json` (taken verbatim from the brief).

## Later requests (during design review)
- More dynamic, scroll-driven animation. Experience: the timeline dot represents time as you scroll and the text appears. Other sections: a few tasteful effects, not too much.
- Terminal look: each section heading is a command that types itself while scrolling, and its result appears with scrolling too.
