# ProofOfVisit contracts

The Foundry project for the site's soulbound ERC-721, `ProofOfVisit`. It is
built, tested and deployed with Foundry, and it must run unchanged on every EVM
chain the site lists.

```
src/                  Solidity contracts (ProofOfVisit, ERC-5192 interface)
test/                 unit, fuzz, invariant, fork and deployment checks
script/               deploy, operate and deployment-check scripts
scripts/              local gates CI runs (coverage)
deployments/          one <chainId>.json per deployed contract
schema/               the JSON Schema those files follow
foundry.toml          pinned compiler, EVM version, chain and test profiles
slither.config.json   static-analysis settings: foundry, src/ only, medium bar
requirements-slither.txt Slither and its dependencies, pinned for CI
.gas-snapshot         gas per contract test, checked in CI
```

## Requirements

- [Foundry](https://getfoundry.sh/) 1.10.0: `foundryup --install v1.10.0`.
  CI pins the same release.
- Python 3.10 or newer, for Slither, only when running it locally. CI installs
  the pinned Slither into its own virtualenv.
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
| `FOUNDRY_PROFILE=invariant forge test --match-contract ProofOfVisitInvariantTest` | The invariant suite at the CI profile's runs and depth (600 runs × depth 200) |
| `FOUNDRY_PROFILE=ci-deep forge test --match-contract ProofOfVisitInvariantTest` | A deeper local invariant soak (2000 runs × depth 500), too slow for CI |
| `NEXT_PUBLIC_POV_CHAIN_IDS=<ids> RPC_URL_<chainId>=<url> forge test --match-contract ProofOfVisitForkTest` | Deploy and claim on forks of the configured chains; a chain without its `RPC_URL_<chainId>` set is skipped with a message naming the variable |
| `forge snapshot --no-match-test "^(testFuzz\|invariant)" --no-match-contract "DeploymentsTest\|ProofOfVisitForkTest\|.*ScriptTest"` | Write `.gas-snapshot`, after an intended gas change |
| `forge snapshot --check --no-match-test "^(testFuzz\|invariant)" --no-match-contract "DeploymentsTest\|ProofOfVisitForkTest\|.*ScriptTest"` | Fail if any contract test's gas differs from `.gas-snapshot` |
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
  the tests that keep it at 100%. A covered line does not mean a covered
  branch: an `if` whose revert arm no test triggers fails the gate while every
  line is green, so cover both outcomes of every guard.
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
  `forge snapshot --check --no-match-test "^(testFuzz|invariant)" --no-match-contract "DeploymentsTest|ProofOfVisitForkTest|.*ScriptTest"`
  fails when a contract test's gas changes. Run the same command without
  `--check` and commit the file with the intended change, so the difference
  is visible in the pull request. The tests left out are the ones whose gas
  can never be reproducible: the deployment check's tests read directories
  with absolute paths, so their gas follows the checkout path; the script
  tests (the `*ScriptTest` contracts) read and parse `foundry.toml`, so their
  gas follows that file's byte size and even a comment edit moves it; fuzz
  and invariant tests run random inputs, so their gas follows the seed; and
  the fork tests follow the remote chain. Fuzz and invariant tests are
  matched by their `testFuzz`/`invariant` function prefix rather than by
  contract name, so a fuzz test added to a unit-test contract is still left
  out. Any test that takes parameters must therefore be named `testFuzz_...`
  (Foundry fuzzes every parameterised `test*` function, whatever its name)
  and an invariant `invariant_...`; CI fails on a parameterised `test*`
  function without the `testFuzz_` prefix. CI likewise fails when a contract
  with test functions in a `*.s.t.sol` file is not named `*ScriptTest`, since
  the snapshot's exclusion is by that suffix. Fuzz and invariant gas is
  therefore not tracked in `.gas-snapshot`: read it per run with `forge test
  --gas-report --match-contract ProofOfVisitFuzzTest` or `--match-contract
  ProofOfVisitInvariantTest`.
- **Size.** `forge build --sizes` fails when a runtime contract exceeds the
  24 KB EIP-170 limit.

`forge fmt --check`, `forge build` and `forge test` run beside them.

## Testing beyond the unit suite

`test/ProofOfVisit.fuzz.t.sol`, `test/ProofOfVisitInvariant.t.sol` and
`test/ProofOfVisit.fork.t.sol` are the suites #37 added around the unit
tests, looking for the cases the unit tests did not think of.

- **Fuzz.** Every external function is driven with bounded random inputs
  (addresses from the whole space plus the test actors, token ids around the
  minted boundary, the two roles plus an unknown one, callers that hold no
  role), and each test is an oracle: the expected outcome is derived from
  the specification and the observed pre-call state, so any divergence
  fails. Runs are pinned at 1024 in `foundry.toml` (Foundry's own default is
  256, so a toolchain upgrade cannot lower the bar); a local soak raises them
  without editing the file: `FOUNDRY_FUZZ_RUNS=100000 forge test
  --match-contract ProofOfVisitFuzzTest`. The fuzz seed is not pinned, so these
  tests are excluded from `.gas-snapshot` and their gas is read per run rather
  than tracked (see [Gates CI enforces](#gates-ci-enforces)).
- **Invariants.** A handler (`ProofOfVisitHandler`) is the only caller the
  fuzzer drives: it mints, tries transfers and approvals, grants, revokes
  and renounces roles, sets the URIs, sets the daily cap and advances the
  chain's time, from random actors of a bounded
  pool, recording what happened in ghost variables. The invariants it leaves
  the contract against: no address holds more than one token; the balances
  sum to `totalMinted()`; token ids are exactly `1..totalMinted()`; a
  token's owner never changes after mint; `locked` is true for every minted
  token; only an account holding `MINTER_ROLE` at the time ever minted; only
  the admin ever changed roles or the token URI; the day's minted count
  matches the handler's mirror, the rollover at each UTC midnight included,
  and no mint ever passed the day's cap; and only the admin ever changed the
  cap. Each was shown to
  catch a bug by breaking the rule it guards and watching it fail.
- **Invariant profiles.** The default profile runs a shallow smoke pass
  (16 runs × depth 32) so `forge test` stays quick. CI runs the `invariant`
  profile, 600 runs × depth 200 (about a minute); a local soak before a
  deployment can use `ci-deep`, 2000 runs × depth 500 (about ten minutes):
  `FOUNDRY_PROFILE=ci-deep forge test --match-contract
  ProofOfVisitInvariantTest`.
- **Fork tests.** `ProofOfVisitForkTest` deploys the contract with the
  deploy script on a fork of every chain in `NEXT_PUBLIC_POV_CHAIN_IDS` —
  the same variable the site reads — and mints, attempts a transfer and
  reads through it, proving the compiled bytecode and `evm_version` run on
  each chain's real state. Each chain's endpoint comes from
  `RPC_URL_<chainId>`; a chain without it is skipped with a message naming
  the variable, and with no chain to test the whole test is skipped, so a
  vacuous pass is never reported. CI runs them in their own job over the
  chains' public RPCs, which an outage takes down: the job is reported on
  the pull request but is not part of `CI gate`, so an outage never blocks
  a merge.

### Mutation testing

[Gambit](https://github.com/Certora/gambit) generates the mutants; run it
over the contract with the pinned compiler and remappings:

```console
gambit mutate --filename src/ProofOfVisit.sol --outdir <outdir> \
  --solc_evm_version prague --solc_optimize \
  --solc_remappings "forge-std/=lib/forge-std/src/" \
                   "@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/"
```

`gambit` needs a `solc` 0.8.30 binary on the `PATH` (solc-select installs
one; Foundry's own downloads live elsewhere). Then, for every mutant under
`<outdir>/mutants/`: copy it over `src/ProofOfVisit.sol`, run
`forge test`, restore the original — a mutant the suite cannot kill is a
gap in the tests, and each must be closed with a new test or justified in
the pull request that reports the run. This is not a CI gate: it runs once
per contract change of note (the run before the first deployment is in
#37's pull request); the current contract yields 22 mutants and a full
kill run takes a few minutes.

The deployment and operation scripts have their own campaign, with the same
compiler, EVM version, optimizer and remappings. Run it once per script file:

```console
for file in script/Deploy.s.sol script/ScriptInputs.sol script/Deployments.sol; do
  gambit mutate --filename "$file" --outdir "gambit-$(basename "$file" .sol)" \
    --solc_evm_version prague --solc_optimize \
    --solc_remappings "forge-std/=lib/forge-std/src/" \
                     "@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/"
done
```

`--solc_optimize` matches `optimizer = true` in `foundry.toml`. Then
`scripts/run-mutants.sh <gambit-outdir> <source-file>` copies each mutant over
the source, runs `forge test`, restores the source, and lists the survivors:

```console
for file in script/Deploy.s.sol script/ScriptInputs.sol script/Deployments.sol; do
  ./scripts/run-mutants.sh "gambit-$(basename "$file" .sol)" "$file"
done
```

Close every survivor with a test or a justification. If Gambit's own compile
pass stalls on a script mutant, add `--skip_validate`: the `forge test` run
compiles the mutant anyway, and one that does not compile fails and counts as
killed. The December 2026 run generated 1,467 script mutants (677 in
`Deploy.s.sol`, 107 in `ScriptInputs.sol` and 683 in `Deployments.sol`); its
survivors and their reasons are in the pull request that reported the run.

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

## Deploying

One script, one command, for every chain the configuration lists. A
`forge script` runs against a fork and its transactions are mined after the
script returns, so a deployment runs in two steps with the same command: the
first broadcasts the deployment, the second — run again once forge reports
`ONCHAIN EXECUTION COMPLETE` — checks the contract on-chain and writes the
record. The second step broadcasts nothing; no wallet is needed.

Deployment keys never live in a file or an environment variable. Import the
admin wallet to Foundry's keystore once (the deploy scripts accept
`--ledger` just as well):

```console
cast wallet import pov-admin --interactive
```

Set the variables the deployment needs (`.env.example` names them):
`RPC_URL_<chainId>`, `POV_ADMIN`, `POV_MINTER` and `POV_TOKEN_URI`, plus the
optional `POV_CHAIN_NAME` (written to the record for a chain the site's
chain library does not know; defaults to "Chain <id>"). Then:

```console
forge script script/Deploy.s.sol --rpc-url spicy --account pov-admin --broadcast --verify --ffi
```

What the script enforces before anything is broadcast:

- The signer must be `POV_ADMIN`: the constructor grants the admin
  `DEFAULT_ADMIN_ROLE` and `setTokenURI` is restricted to it, so any other
  account fails the simulation and nothing is sent.
- It refuses a missing or zero `POV_ADMIN` or `POV_MINTER`, an admin that is
  also the minter, and a missing `POV_TOKEN_URI` or one that is not
  `ipfs://`, `https://` or `ar://`.
- It refuses to deploy over a chain whose `deployments/<chainId>.json`
  already records a deployment (see `POV_FORCE_REDEPLOY` below).
- `--ffi` lets the script read `git rev-parse HEAD` for the record's
  `gitCommit` — the record step cross-checks it against the commit foundry
  recorded in the broadcast, so the file cannot record the wrong provenance —
  and run `git status --porcelain` over the source the compiler reads
  (`src/`, `lib/`, `foundry.toml`, `remappings.txt`). A dirty tree is refused
  with `DirtyWorkingTree` naming the files: the record claims the bytecode was
  built from `gitCommit`, so commit or stash first — and that commit must
  already be on `main`. PRs here are squash-merged and branches are deleted,
  so a commit that only ever lived on a feature branch becomes unreachable,
  and the record would name provenance nobody can check out.
- `--verify` verifies the source through the chain's `[etherscan]` entry
  once the transactions are mined.

Run the same command again after the broadcast. That step reads the mined
receipts from `broadcast/Deploy.s.sol/<chainId>/run-latest.json`, checks the
roles, the token URI, the ERC interfaces, `totalMinted() == 0` and the daily
cap still being 0 on-chain,
and writes `deployments/<chainId>.json` — which it validates with the same
check CI runs on the committed files. A fresh deployment mints nothing: the
daily cap starts at 0, so before claims open, run
`SetDailyCap` (under [Operating the deployment](#operating-the-deployment))
to set the chain's cap. It refuses when the inputs changed
between the two steps, when the working tree's commit is not the one the
deployment was built from, and when the broadcast's transactions failed or
are not confirmed yet. A broadcast that is not provably newer than the
record — an older leftover from another checkout, or a record that cannot
be read — is refused with `StaleBroadcast` naming both transactions; the
block numbers decide, and `POV_FORCE_REDEPLOY=true` is the way past one.
Deploy from an up-to-date `main` checkout — merge the chain configuration
first (see [Add a chain](#add-a-chain)), since the record's `gitCommit` must
stay reachable — then commit the file with the deployment notes in a
follow-up PR.

### An interrupted broadcast

If the first run is interrupted after the transactions were sent — Ctrl-C
while waiting for the receipts, or an RPC timeout — `run-latest.json` holds
the transactions without their receipts, and every plain rerun refuses with
`InvalidBroadcast("... has no receipt yet")`: a rerun broadcasts nothing, so
it never fills them in. Fetch them with `--resume`, which completes the
broadcast without deploying again:

```console
forge script script/Deploy.s.sol --rpc-url spicy --account pov-admin --resume --ffi
```

Once forge reports the transactions mined, the plain rerun records the
deployment. `POV_FORCE_REDEPLOY=true` stays the last resort: it abandons the
contract already on-chain and broadcasts a fresh one.

### Forcing a redeploy

Every run with `POV_FORCE_REDEPLOY=true` deploys a fresh contract, even when
`deployments/<chainId>.json` already records one. Use it only for a
deliberate redeploy: broadcast with the flag set, then run the command
without it to record the new deployment over the old file, and unset it
afterwards. Without the flag a recorded chain refuses to deploy again, and
a broadcast that is not provably newer than the record is refused with
`StaleBroadcast` — the flag is also the way past a leftover broadcast from
an older deployment.

### Verification fallback

`--verify` runs after the broadcast; if it fails (explorer hiccup, rerun),
verify by hand — the `[etherscan]` entry supplies the verifier, the key and
its URL:

```console
forge verify-contract --rpc-url spicy --watch \
  --constructor-args $(cast abi-encode "constructor(address,address)" "$POV_ADMIN" "$POV_MINTER") \
  <address> src/ProofOfVisit.sol:ProofOfVisit
```

## Operating the deployment

The operation scripts read the contract address from
`deployments/<chainId>.json`; the chain comes from `block.chainid`, so the
commands are the same on every chain. The signer must be the deployment's
admin — the contract's role checks refuse any other account before anything
is broadcast — and the record is never rewritten: it describes the
deployment, not the later operations.

```console
# Relayer rotation: grant the new wallet, then revoke the old one
POV_MINTER=<new-relayer> forge script script/GrantMinter.s.sol \
  --rpc-url spicy --account pov-admin --broadcast
POV_MINTER=<old-relayer> forge script script/RevokeMinter.s.sol \
  --rpc-url spicy --account pov-admin --broadcast

# Change the metadata URI
POV_TOKEN_URI=ipfs://<new-cid> forge script script/SetTokenURI.s.sol \
  --rpc-url spicy --account pov-admin --broadcast

# Set the day's mint cap (and pause minting with 0)
POV_DAILY_CAP=100 forge script script/SetDailyCap.s.sol \
  --rpc-url spicy --account pov-admin --broadcast
```

`POV_DAILY_CAP` is a plain decimal number, and 0 is valid: a fresh
deployment mints nothing until this script sets a cap, and `0` is also the
emergency brake — a leaked relayer key can then mint at most the cap per UTC
day, and setting 0 stops it outright while the key is rotated. A cap below
the mints already made today holds until the next UTC day begins; a higher
cap applies immediately. `dailyCap()` and `mintsToday()` on the contract
answer for the state, so the site's claim flow can read how close the day
is.

Grant before revoke: `RevokeMinter` cannot see how many minters are left,
and a chain with no minter can no longer mint. Both refuse an address that
is not the relayer (`NotAMinter`) or, for `GrantMinter`, the admin itself —
the one recorded at deployment or the current `DEFAULT_ADMIN_ROLE` holder
after a rotation — and an address that already holds the role. `SetTokenURI`
validates the URI the way the deploy script does; `tokenURI` answers for a
minted token only, so the change is confirmed by the `TokenURIUpdated` and
ERC-4906 `BatchMetadataUpdate` events it emits.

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
4. Commit the configuration — the `.env.example` names, the `foundry.toml`
   alias and `[etherscan]` entry — and merge it to `main` before deploying:
   the deploy command refuses an uncommitted `foundry.toml` with
   `DirtyWorkingTree`, and the record's `gitCommit` must name a commit that
   stays reachable — PRs here are squash-merged, so a commit that only ever
   lived on a feature branch is deleted with it. Deploy from an up-to-date
   `main` checkout; the record is committed afterwards, in a follow-up.
5. Deploy as described under [Deploying](#deploying): the script validates
   its inputs, broadcasts the deployment and the `setTokenURI` call, and the
   rerun writes the record. No address, block or transaction is copied by
   hand.
6. Commit `deployments/<chainId>.json` with the deployment notes, and run
   the deployment check.
7. Add the chain id to `NEXT_PUBLIC_POV_CHAIN_IDS` (comma-separated, order is
   the order the site offers) and set its `RPC_URL_<chainId>` where the site
   runs too. Add both to the fork-test job's env in
   `.github/workflows/ci.yml` (its public RPC URL), so the fork tests cover
   the new chain.
8. Confirm the source is verified on the chain's explorer.

## Secrets

- Deployment keys live in Foundry's keystore, never in a file:
  `cast wallet import <name> --interactive`, then `--account <name>`. Do not
  put `PRIVATE_KEY` in `.env`.
- RPC and verifier keys are environment variables only. `.env.example` lists
  names, never values.
- Tests must not need a key or a network. Anvil's well-known development keys
  are acceptable in tests and are not secrets.
