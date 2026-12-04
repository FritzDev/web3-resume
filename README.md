# web3-resume

A one-page resume site in English and French. Connecting a wallet switches it to a terminal personality and lets the visitor claim a free, non-transferable **Proof of Visit** NFT on Chiliz Chain or Base, gasless for the visitor.

Work in progress: see [docs/PLAN.md](docs/PLAN.md) for the plan and the [milestones](../../milestones) for progress. The approved design lives in [design-kit/](design-kit/).

The design tokens are ported into `web/src/app/globals.css`, so the site builds from `web/` alone and a Vercel project can use `web` as its Root Directory. Nothing is imported from `design-kit/` at build time: a change to `design-kit/design/tokens.css` must be copied into `globals.css` by hand, and `web/src/lib/design-system.test.ts` pins the palette so a forgotten port fails the tests.

Portions © 2025 Reown, Inc. All Rights Reserved.
