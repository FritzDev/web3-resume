# Resume website — starter kit

Everything from the design phase, ready to start building the real site in Next.js with Claude Code.

## Start here

1. Open `prototype/index.html` in Chrome, Edge or Safari (double-click works, no server needed). Use the **Prototype controls** panel to jump between states. Resize the window to see the mobile layout.
   - `index.html?phase=connected` opens straight in terminal mode.
   - `index.html?controls=closed` starts with the controls folded.
   - `prototype/pov-states.html` shows all 11 Proof of Visit states side by side.
2. Read `docs/SPEC.md`: behaviour, state machines, motion and open items.
3. Create the Next.js app, copy this kit into it (for example under `design-kit/`), and keep `CLAUDE.md` at the repo root so Claude Code picks it up.

## What's inside

| Path | What it is |
|---|---|
| `prototype/` | Standalone clickable prototype (single HTML files, everything inlined, works offline except web fonts). |
| `docs/BRIEF.md` | The original brief plus the later requests. |
| `docs/SPEC.md` | Implementation spec: states, flows, motion table, accessibility, open items. |
| `design/styles.css` | All styles from the prototype: tokens, both personalities, sections, scroll animations, reduced motion. |
| `design/tokens.css`, `design/tokens.json` | Colors, type sizes, spacing, radii, timings as CSS variables / JSON. |
| `content/en.json`, `content/fr.json` | Every piece of copy in both languages (experience, skills, UI strings, PoV states, form). |
| `assets/` | Placeholder portrait, its two pixel versions, Proof of Visit artwork (SVG and 1000 px PNG). |
| `nft/metadata.example.json` | Example token metadata. |
| `scripts/pixelate.py` | Turns your real photo into the two pixel portraits (`pip install pillow`). |
| `scripts/generate-nft-artwork.py` | Regenerates the NFT artwork SVG. |
| `design-source/` | Raw design-canvas files, for reference only (image URLs in them point to the canvas, not to this folder). |

## Notes

- The prototype simulates the wallet, the claim, GitHub data and the form. Nothing calls a real chain or API.
- GitHub numbers are sample data. Repository descriptions are intentionally left as placeholders.
- Scroll animations use CSS scroll-driven animations: Chrome, Edge and recent Safari. Other browsers show the static layout.
