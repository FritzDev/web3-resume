# web3-resume

A one-page resume site in English and French. Connecting a wallet switches it to a terminal personality and lets the visitor claim a free, non-transferable **Proof of Visit** NFT on Chiliz Chain or Base, gasless for the visitor.

Work in progress: see [docs/PLAN.md](docs/PLAN.md) for the plan and the [milestones](../../milestones) for progress. The approved design lives in [design-kit/](design-kit/).

`web/src/app/globals.css` imports the design tokens from `design-kit/design/tokens.css`, outside the `web/` package. A build that copies or deploys only `web/` cannot resolve it: when the Vercel project uses `web` as its Root Directory, enable "Include files outside the root directory".

Portions © 2025 Reown, Inc. All Rights Reserved.
