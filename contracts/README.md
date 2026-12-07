# ProofOfVisit contracts

The Foundry project for the site's soulbound ERC-721, `ProofOfVisit`. It is
built, tested and deployed with Foundry, and it must run unchanged on every EVM
chain the site lists.

```
src/                  Solidity contracts (ProofOfVisit, ERC-5192 interface)
test/                 unit, fuzz, invariant and deployment checks
script/               deployment and deployment-check scripts
scripts/              local gates CI runs (coverage)
deployments/          one <chainId>.json per deployed contract
schema/               the JSON Schema those files follow
foundry.toml          pinned compiler, EVM version and chain configuration
slither.config.json   static-analysis settings: foundry, src/ only, medium bar
requirements-slither.txt Slither and its dependencies, pinned for CI
.gas-snapshot         gas per contract test, checked in CI
```

The deploy script is #20. Until then `deployments/` holds only `.gitkeep` and
the check accepts it.

## Requirements

- [Foundry](https://getfoundry.sh/) 1.10.0: `foundryup --install v1.10.0`.
  CI pins the same release.
- Python 3, for Slither, only when running it locally. CI installs the pinned
  Slither into its own virtualenv.
- The pinned dependencies, as git submodules:
  `git submodule update --init` from the repository root.

| Dependency | Version | Pinned by |
|---|---|---|
| forge-std | v1.17.0 | submodule commit and `foundry.lock` |
| OpenZeppelin Contracts | v5.7.0 | submodule commit and `foundry.lock` |

Update a dependency deliberately (`forge install <repo>@<tag>`), commit the new
submodule commit and `foundry.lock` in the same change, and say why.

## Commands

Run them from `contracts/`.

| Command | What it does |
|---|---|
| `forge build` | Compile with the pinned solc |
| `forge build --sizes` | Compile and show contract size margins |
| `forge test -vvv` | Unit, fuzz, invariant and deployment checks |
| `forge snapshot --no-match-contract DeploymentsTest` | Write `.gas-snapshot`, after an intended gas change |
| `forge snapshot --check --no-match-contract DeploymentsTest` | Fail if any test's gas differs from `.gas-snapshot` |
| `./scripts/check-coverage.sh` | Fail unless `src/` is 100% lines and branches |
| `.venv/bin/slither .` | Static analysis, failing at medium and above |
| `forge fmt --check` | Formatting (CI fails on a diff; `forge fmt` fixes it) |
| `forge script script/CheckDeployments.s.sol:CheckDeployments` | Validate every deployment file |
| `forge config --json` | Show the resolved config, including chain aliases |

`forge config --json` prints the chain aliases as environment placeholders:

```console
$ forge config --json | jq '.rpc_endpoints'
{"spicy": "${RPC_URL_88882}", "base_sepolia": "${RPC_URL_84532}",
 "chiliz": "${RPC_URL_88888}", "base": "${RPC_URL_8453}"}
```

Foundry reads `contracts/.env` (ignored) or the shell environment. Copy the
repository's `.env.example` there and fill the values you need; it is not
`web/.env.local`.

## Gates CI enforces

Every change under `contracts/` must pass these gates. Run them locally before
pushing; CI runs the same commands.

- **Coverage.** `./scripts/check-coverage.sh` runs `forge coverage` and fails
  unless every line and branch of `src/` is hit. Tests and scripts stay out of
  the measurement: the bar is the contract's own code. Every change ships with
  the tests that keep it at 100%.
- **Static analysis.** Slither 0.11.4, failing at medium severity and above.
  Install it once into an ignored virtualenv:
  `python3 -m venv .venv && .venv/bin/pip install -r requirements-slither.txt`.
  That file pins Slither and every package it pulls in, so the analysis runs
  the same versions on every machine; after a deliberate upgrade, regenerate
  it with `pip freeze` in a clean virtualenv.
  `slither.config.json` pins the Foundry framework, sets the bar, and leaves
  `lib/`, `test/` and `script/` out of the report. Slither matches those
  patterns anywhere in the file's absolute path, so each carries the
  `contracts/` prefix: a bare `lib/` would also drop a future `src/lib/`.
  Accept one finding at a time, with its reason after `--`, on the line above
  the flagged one: `// slither-disable-next-line <detector> -- <why>`.
  `detectors_to_exclude` in `slither.config.json` silences a detector for the
  whole project, so it is a last resort and the pull request must justify it;
  never lower the bar for a whole file.
- **Gas.** `.gas-snapshot` is committed and
  `forge snapshot --check --no-match-contract DeploymentsTest` fails when a
  contract test's gas changes. Run the same command without `--check` and
  commit the file with the intended change, so the difference is visible in the
  pull request. The deployment check's tests are left out: they read
  directories with absolute paths, so their gas follows the checkout path and
  can never match between a laptop and the runner.
- **Size.** `forge build --sizes` fails when a runtime contract exceeds the
  24 KB EIP-170 limit.

`forge fmt --check`, `forge build` and `forge test` run beside them.

## Compiler and EVM version

`solc = "0.8.30"` and `evm_version = "prague"` are pinned in `foundry.toml`.
One compiler and one EVM version compile one bytecode for every chain; the
contract has no chain-specific code and no per-chain build.

Checked on 7 December 2026:

- **Chiliz** documents 0.8.30 as the compiler ceiling and Prague as the target
  EVM version ([Developers FAQ](https://docs.chiliz.com/learn/developers-faq)).
  Spicy enabled Cancun and Prague in v2.8.0 (18 May 2026), and Chiliz Chain
  enabled Cancun/Pectra on 30 June 2026
  ([blockchain code changes](https://docs.chiliz.com/chiliz-chain-changelog/blockchain-code-changes)).
- **Base** incorporated the Ethereum Pectra EIPs in Isthmus (Base Sepolia
  17 April 2025, Base 9 May 2025), so Base Sepolia and Base run Prague
  ([Base upgrades](https://docs.base.org/upgrades/overview)).
- **OpenZeppelin v5.7.0** requires `^0.8.24`; `forge build` compiles it with
  0.8.30 at Prague.

Because all four chains run Prague, `PUSH0`, `MCOPY` and transient storage are
available. The contract does not need them, but nothing forbids them.

### Re-check when adding a chain

1. Read the chain's upgrade history and its compiler/EVM guidance; confirm it
   runs **Prague**.
2. If it does not, lower `evm_version` (and `solc` if its compiler ceiling is
   lower) **for every chain**, rebuild, run all tests, and update this section
   and the `evmVersion` const in `schema/deployment.schema.json`. Never build
   per chain.
3. If the EVM version changed, every deployed contract must be redeployed and
   each `deployments/<chainId>.json` updated: same source, new bytecode,
   new addresses.
4. Confirm the explorer verifies a Prague build (Routescan, Blockscout and
   Etherscan v2 all accept the version).

## Chains

Each alias reads its endpoint from the environment. No RPC URL or key is
committed.

| Alias | Chain id | RPC variable | Verifier |
|---|---|---|---|
| `spicy` | 88882 | `RPC_URL_88882` | Routescan testnet, `CHILIZ_VERIFIER_API_KEY` |
| `base_sepolia` | 84532 | `RPC_URL_84532` | Etherscan v2, `ETHERSCAN_API_KEY` |
| `chiliz` | 88888 | `RPC_URL_88888` | Routescan mainnet, `CHILIZ_VERIFIER_API_KEY` |
| `base` | 8453 | `RPC_URL_8453` | Etherscan v2, `ETHERSCAN_API_KEY` |

`[rpc_endpoints]` and `[etherscan]` in `foundry.toml` hold the aliases; the
values live in the environment. `forge script ... --rpc-url spicy --verify`
uses the matching entry. Routescan's Etherscan-compatible API accepts any
non-empty key for `forge verify-contract`, so `CHILIZ_VERIFIER_API_KEY` only
has to be set.

## Deployment files

`deployments/<chainId>.json` is the single source of truth the site reads at
build time. Its format is [`schema/deployment.schema.json`](schema/deployment.schema.json);
the fields are:

| Field | Meaning |
|---|---|
| `chainId` | Must equal the file name |
| `name` | Human-readable chain name |
| `address` | The deployed contract |
| `deployBlock` | Block the deployment was mined in |
| `transactionHash` | The deployment transaction |
| `gitCommit` | Full commit the bytecode was built from |
| `compilerVersion` | Must equal `solc` in `foundry.toml` |
| `evmVersion` | Must equal `evm_version` in `foundry.toml` |
| `admin` | Address that manages roles |
| `minter` | Address allowed to mint (the relayer) |
| `tokenUri` | The metadata URI (`ipfs://`, `https://` or `ar://`) the deploy script sets with `setTokenURI` right after deployment, before any mint. The admin can change it later with `setTokenURI`; the file records the URI set at deployment |

The site also reads the optional `nativeCurrency`, `explorer`, `rpcUrl` and
`badge` fields for a chain its chain library does not know; add them only then.

Example, with placeholder values:

```json
{
  "chainId": 84532,
  "name": "Base Sepolia",
  "address": "0x0000000000000000000000000000000000000000",
  "deployBlock": 12345678,
  "transactionHash": "0x0000000000000000000000000000000000000000000000000000000000000000",
  "gitCommit": "0000000000000000000000000000000000000000",
  "compilerVersion": "0.8.30",
  "evmVersion": "prague",
  "admin": "0x0000000000000000000000000000000000000000",
  "minter": "0x0000000000000000000000000000000000000000",
  "tokenUri": "ipfs://bafy..."
}
```

The check rejects a missing or extra field, a field with the wrong JSON type
(a quoted `chainId`, a numeric `name`), a wrong address/hash/commit shape,
a `chainId` that differs from the file name, and a compiler or EVM version that
differs from `foundry.toml`. `forge test` runs it on the committed files, and a
test in `test/Deployments.t.sol` proves a malformed file makes it fail. CI also
runs `forge script script/CheckDeployments.s.sol:CheckDeployments`.

## Add a chain

Configuration only; no contract code changes.

1. Add the chain's RPC variable name to `.env.example` (`RPC_URL_<chainId>`),
   and its alias to `[rpc_endpoints]` in `foundry.toml`. Set the value locally
   and in the deployment environment; never commit it.
2. Add an `[etherscan]` entry for the alias: Etherscan v2 (`chain = <id>`,
   `url = "https://api.etherscan.io/v2/api"`) for an Etherscan-supported
   chain, or the chain explorer's Etherscan-compatible URL (Routescan,
   Blockscout). Add the verifier key's variable name to `.env.example` if the
   chain needs a new one.
3. Run the EVM re-check above. If the chain cannot run Prague, nothing ships
   until every chain moves to the lower version and all are redeployed.
4. Deploy with the #20 script: `--rpc-url <alias> --account <keystore>
   --verify`. The script sets the token URI with `setTokenURI` right after
   deployment, before any mint. Record the address, block, transaction,
   commit, compiler and EVM versions, admin, minter and the token URI set.
5. Write `deployments/<chainId>.json`, run the deployment check, and commit it
   with the deployment notes.
6. Add the chain id to `NEXT_PUBLIC_POV_CHAIN_IDS` (comma-separated, order is
   the order the site offers) and set its `RPC_URL_<chainId>` where the site
   runs too.
7. Confirm the source is verified on the chain's explorer.

## Secrets

- Deployment keys live in Foundry's keystore, never in a file:
  `cast wallet import <name> --interactive`, then `--account <name>`. Do not
  put `PRIVATE_KEY` in `.env`.
- RPC and verifier keys are environment variables only. `.env.example` lists
  names, never values.
- Tests must not need a key or a network. Anvil's well-known development keys
  are acceptable in tests and are not secrets.
