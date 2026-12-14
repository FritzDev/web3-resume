// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/ERC165.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC721Metadata} from "@openzeppelin/contracts/token/ERC721/extensions/IERC721Metadata.sol";
import {Deployments} from "./Deployments.sol";
import {ScriptInputs} from "./ScriptInputs.sol";
import {IERC5192} from "../src/IERC5192.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @title Deploy
/// @notice Deploys ProofOfVisit on any EVM chain the configuration lists and
/// records the deployment, with one command for every chain:
///
/// ```console
/// forge script script/Deploy.s.sol --rpc-url <alias> --account <keystore> --broadcast --verify --ffi
/// ```
///
/// A `forge script` runs against a fork and its transactions are mined after
/// the script returns, so the command runs in two steps:
///
/// 1. The first run broadcasts the deployment and the `setTokenURI` call, and
///    checks the resulting state while it is still the simulation.
/// 2. Once forge reports `ONCHAIN EXECUTION COMPLETE`, the same command run
///    again reads the mined receipts from
///    `broadcast/Deploy.s.sol/<chainId>/run-latest.json`, checks the contract
///    on-chain, and writes `deployments/<chainId>.json`.
///
/// The second step broadcasts nothing: the signing account is only needed for
/// step 1, and the rerun is a dry run. The script refuses to record a
/// broadcast whose transactions failed or that is not provably newer than
/// the recorded deployment, and refuses to deploy again over a recorded
/// deployment unless `POV_FORCE_REDEPLOY=true` (documented in
/// `contracts/README.md`).
/// @dev The signing account must be the admin: it deploys the contract, and
/// `setTokenURI` is restricted to `DEFAULT_ADMIN_ROLE`. The chain comes from
/// `block.chainid`, so no chain id, address or RPC URL is written here.
contract Deploy is Script {
    /// @notice Everything the two steps read from the environment.
    struct Config {
        uint256 chainId;
        address admin;
        address minter;
        string tokenUri;
        string chainName;
        bool force;
        string gitCommit;
    }

    /// @notice The deployment to record, read from the broadcast receipts.
    struct Broadcast {
        string commit;
        address contractAddress;
        string transactionHash;
        uint256 deployBlock;
        string tokenUri;
        address admin;
        address minter;
    }

    /// @notice `deployments/<chainId>.json` already records a deployment.
    /// Set `POV_FORCE_REDEPLOY=true` to deploy anyway.
    /// @param file The recorded deployment file.
    error DeploymentAlreadyRecorded(string file);

    /// @notice The broadcast of a previous run exists but cannot be recorded:
    /// its transactions failed, are still unconfirmed, or the file is
    /// malformed. Unconfirmed receipts are fetched by rerunning the command
    /// with `--resume`; a failed or malformed broadcast is left behind only
    /// by `POV_FORCE_REDEPLOY=true`, which deploys a fresh contract.
    /// @param file The broadcast receipts file.
    /// @param reason Why it cannot be recorded.
    error InvalidBroadcast(string file, string reason);

    /// @notice A usable broadcast is not the recorded deployment, and it is
    /// not provably newer either: its deploy block is at or below the
    /// record's, or the record could not be read to tell. A record is never
    /// overwritten without that proof; `POV_FORCE_REDEPLOY=true` deploys
    /// past the broadcast.
    /// @param deploymentFile The recorded deployment file.
    /// @param recorded The record's deployment transaction, empty when the
    /// record could not be read.
    /// @param broadcast The broadcast's deployment transaction.
    error StaleBroadcast(string deploymentFile, string recorded, string broadcast);

    /// @notice An input changed between the deployment and the run that would
    /// record it; the record must describe the contract as deployed.
    /// @param name The environment variable.
    /// @param deployed The value the deployment used.
    /// @param current The value this run read.
    error InputChangedAtDeployment(string name, string deployed, string current);

    /// @notice The commit the broadcast was built from differs from the
    /// working tree's, so the file would record the wrong provenance. Re-run
    /// from the deployed commit, or redeploy from this one.
    /// @param recorded The commit foundry recorded in the broadcast.
    /// @param current The commit of the working tree.
    error CommitMismatch(string recorded, string current);

    /// @notice The contract on-chain is not in the state a fresh deployment
    /// must be in, so it is not recorded.
    /// @param check The check that failed.
    error DeployedStateMismatch(string check);

    function run() external {
        Config memory c = _config();
        string memory deploymentFile = string.concat("deployments/", vm.toString(c.chainId), ".json");
        // Foundry writes the broadcast receipts under the script's file name;
        // renaming script/Deploy.s.sol renames this directory.
        string memory broadcastFile =
            string.concat("broadcast/Deploy.s.sol/", vm.toString(c.chainId), "/run-latest.json");
        _run(c, deploymentFile, broadcastFile);
    }

    /// @notice One of the two steps: deploy, or verify a broadcast and record
    /// it. Public so the tests can drive both steps with their own paths.
    /// @param c The validated inputs.
    /// @param deploymentFile Where the record is written.
    /// @param broadcastFile Where the receipts are read from.
    /// @return pov The deployed (step 1) or recorded (step 2) contract.
    function _run(Config memory c, string memory deploymentFile, string memory broadcastFile)
        public
        returns (ProofOfVisit pov)
    {
        bool broadcastExists = vm.exists(broadcastFile);
        Broadcast memory b;
        string memory problem = "";
        if (broadcastExists) (b, problem) = _readBroadcast(broadcastFile);
        bool usable = broadcastExists && bytes(problem).length == 0;

        if (vm.exists(deploymentFile)) {
            // Force is the explicit way past any recorded state, so it never
            // reads the record: a stale file that no longer validates (a
            // pinned version bump) cannot block the redeploy it calls for.
            if (c.force) return _deployPhase(c);
            if (usable) {
                (string memory recordedHash, uint256 recordedBlock, bool readable) = _recordHead(deploymentFile);
                // The broadcast already recorded: a rerun has nothing to do.
                if (readable && ScriptInputs.equal(recordedHash, b.transactionHash)) {
                    revert DeploymentAlreadyRecorded(deploymentFile);
                }
                // Block numbers only grow, so a broadcast mined above the
                // record's block is provably the newer deployment: record it
                // (this is the rerun after a forced redeploy).
                if (readable && b.deployBlock > recordedBlock) {
                    return _finalize(c, b, deploymentFile);
                }
                // Anything else — an older broadcast, a same-block ambiguity
                // or a record that cannot be read — never overwrites the
                // file. Force deploys past it.
                revert StaleBroadcast(deploymentFile, recordedHash, b.transactionHash);
            }
            revert DeploymentAlreadyRecorded(deploymentFile);
        }
        if (usable) {
            return _finalize(c, b, deploymentFile);
        }
        if (broadcastExists && !c.force) revert InvalidBroadcast(broadcastFile, problem);
        return _deployPhase(c);
    }

    /// @notice Step 1: broadcast the deployment and the token URI, then check
    /// the state the transactions will produce.
    /// @dev The signer must be the admin: the constructor grants the admin
    /// `DEFAULT_ADMIN_ROLE`, and `setTokenURI` is restricted to it, so a
    /// wrong account fails the simulation before anything is broadcast. No
    /// inline check can name the signer more clearly than that error does:
    /// in a broadcast, the transactions run as the signing wallet, which the
    /// script cannot observe any other way.
    function _deployPhase(Config memory c) internal returns (ProofOfVisit pov) {
        vm.startBroadcast();
        pov = new ProofOfVisit(c.admin, c.minter);
        pov.setTokenURI(c.tokenUri);
        vm.stopBroadcast();

        _assertDeployedState(pov, c);

        console.log("ProofOfVisit deployment broadcast on chain", c.chainId);
        console.log("Contract:", address(pov));
        console.log("Admin (the signer):", c.admin);
        console.log("Minter (the relayer):", c.minter);
        console.log("Token URI set before any mint:", c.tokenUri);
        console.log("");
        console.log("Transactions are mined after this command returns.");
        console.log("Once forge reports ONCHAIN EXECUTION COMPLETE, run the");
        console.log("same command again: it checks the contract on-chain and");
        console.log(
            string.concat("writes deployments/", vm.toString(c.chainId), ".json. The rerun broadcasts nothing.")
        );
    }

    /// @notice Step 2: verify a mined broadcast against the chain, then write
    /// and validate the deployment file.
    function _finalize(Config memory c, Broadcast memory b, string memory deploymentFile)
        internal
        returns (ProofOfVisit pov)
    {
        // The file records the commit the bytecode was built from, and the
        // broadcast proves which commit that was.
        if (!ScriptInputs.startsWith(c.gitCommit, b.commit)) {
            revert CommitMismatch(b.commit, c.gitCommit);
        }
        // The record must describe the contract as deployed, not as the
        // environment happens to read now.
        if (b.admin != c.admin) {
            revert InputChangedAtDeployment("POV_ADMIN", vm.toString(b.admin), vm.toString(c.admin));
        }
        if (b.minter != c.minter) {
            revert InputChangedAtDeployment("POV_MINTER", vm.toString(b.minter), vm.toString(c.minter));
        }
        if (!ScriptInputs.equal(b.tokenUri, c.tokenUri)) {
            revert InputChangedAtDeployment("POV_TOKEN_URI", b.tokenUri, c.tokenUri);
        }

        pov = ProofOfVisit(b.contractAddress);
        _assertDeployedState(pov, c);
        _writeDeploymentFile(c, b, address(pov), deploymentFile);

        console.log("Deployment verified on-chain and recorded:");
        console.log(string.concat("  file: ", deploymentFile));
        console.log("  contract:", address(pov));
        console.log("  deploy block:", b.deployBlock);
        console.log(string.concat("  transaction: ", b.transactionHash));
        console.log(string.concat("  git commit: ", c.gitCommit));
        console.log("Commit the file, then run the deployment check:");
        console.log("  forge script script/CheckDeployments.s.sol:CheckDeployments");
    }

    /// @notice Reads and validates every input. Public inputs only: the
    /// signing key never passes through the environment.
    function _config() internal returns (Config memory c) {
        c.chainId = block.chainid;
        c.admin = ScriptInputs.admin(vm);
        c.minter = ScriptInputs.minter(vm);
        ScriptInputs.requireAdminIsNotMinter(c.admin, c.minter);
        c.tokenUri = ScriptInputs.tokenUri(vm);
        c.chainName = ScriptInputs.chainName(vm, c.chainId);
        c.force = ScriptInputs.force(vm);
        c.gitCommit = ScriptInputs.gitCommit(vm);
        // The record claims the bytecode was built from `gitCommit`, so the
        // source the compiler reads must have no uncommitted changes.
        ScriptInputs.requireCleanTree(vm);
    }

    /// @notice Reads the deployment to record from the broadcast receipts.
    /// Fail closed: every field that is missing, malformed or not a
    /// successful ProofOfVisit deployment makes the broadcast unusable.
    /// @return b The deployment the receipts describe.
    /// @return problem Empty when the broadcast can be recorded, the reason
    /// when it cannot.
    function _readBroadcast(string memory file) internal view returns (Broadcast memory b, string memory problem) {
        string memory json = vm.readFile(file);
        (b, problem) = _readDeploymentTransaction(json);
        if (bytes(problem).length != 0) return (b, problem);
        (b, problem) = _readTokenUriTransaction(json, b);
        if (bytes(problem).length != 0) return (b, problem);
        return (b, _readNoMoreTransactions(json));
    }

    /// @dev `transactions[0]` must be the ProofOfVisit deployment and
    /// `receipts[0]` its mined receipt.
    function _readDeploymentTransaction(string memory json)
        private
        view
        returns (Broadcast memory b, string memory problem)
    {
        (b, problem) = _readDeploymentTx(json, b);
        if (bytes(problem).length != 0) return (b, problem);
        return _readDeploymentReceipt(json, b);
    }

    function _readDeploymentTx(string memory json, Broadcast memory b)
        private
        view
        returns (Broadcast memory, string memory problem)
    {
        (uint256 chain, bool ok) = _readUint(json, ".chain");
        if (!ok || chain != block.chainid) return (b, "chain does not match the RPC chain id");
        // Foundry records the short commit; _finalize checks that the full
        // commit being recorded extends it.
        (b.commit, ok) = _readString(json, ".commit");
        if (!ok || bytes(b.commit).length == 0) return (b, "no git commit recorded");

        (string memory kind, bool kindOk) = _readString(json, ".transactions[0].transactionType");
        if (!kindOk || !ScriptInputs.equal(kind, "CREATE")) return (b, "transactions[0] is not a deployment");
        (string memory name, bool nameOk) = _readString(json, ".transactions[0].contractName");
        if (!nameOk || !ScriptInputs.equal(name, "ProofOfVisit")) {
            return (b, "transactions[0] did not deploy ProofOfVisit");
        }
        (b.contractAddress, ok) = _readAddress(json, ".transactions[0].contractAddress");
        if (!ok || b.contractAddress == address(0)) return (b, "transactions[0] has no contract address");
        (b.transactionHash, ok) = _readString(json, ".transactions[0].hash");
        if (!ok) return (b, "transactions[0] has no hash");
        (b.admin, ok) = _readAddress(json, ".transactions[0].arguments[0]");
        if (!ok || b.admin == address(0)) return (b, "transactions[0] has no admin argument");
        (b.minter, ok) = _readAddress(json, ".transactions[0].arguments[1]");
        if (!ok || b.minter == address(0)) return (b, "transactions[0] has no minter argument");
        return (b, "");
    }

    function _readDeploymentReceipt(string memory json, Broadcast memory b)
        private
        pure
        returns (Broadcast memory, string memory problem)
    {
        (string memory status, bool statusOk) = _readString(json, ".receipts[0].status");
        if (!statusOk) {
            return (b, "the deployment transaction has no receipt yet; rerun the command with --resume");
        }
        if (!ScriptInputs.equal(status, "0x1")) return (b, "the deployment transaction failed on-chain");
        (string memory receiptHash, bool hashOk) = _readString(json, ".receipts[0].transactionHash");
        if (!hashOk || !ScriptInputs.equal(receiptHash, b.transactionHash)) {
            return (b, "receipts[0] does not match transactions[0]");
        }
        (address receiptAddress, bool addressOk) = _readAddress(json, ".receipts[0].contractAddress");
        if (!addressOk || receiptAddress != b.contractAddress) {
            return (b, "receipts[0] does not match transactions[0]");
        }
        (string memory blockText, bool blockOk) = _readString(json, ".receipts[0].blockNumber");
        if (!blockOk || !ScriptInputs.startsWith(blockText, "0x")) {
            return (b, "the deployment receipt has no block number");
        }
        (b.deployBlock, blockOk) = _parseUint(blockText);
        if (!blockOk || b.deployBlock == 0) return (b, "the deployment receipt has no block number");
        return (b, "");
    }

    /// @dev `transactions[1]` must be the `setTokenURI` call to the deployed
    /// contract: its shape, its target and its hash.
    function _readUriCall(string memory json, Broadcast memory b)
        private
        pure
        returns (string memory uriTxHash, string memory problem)
    {
        (string memory kind, bool kindOk) = _readString(json, ".transactions[1].transactionType");
        if (!kindOk || !ScriptInputs.equal(kind, "CALL")) return ("", "transactions[1] is not a call");
        (string memory name, bool nameOk) = _readString(json, ".transactions[1].contractName");
        if (!nameOk || !ScriptInputs.equal(name, "ProofOfVisit")) {
            return ("", "transactions[1] did not call ProofOfVisit");
        }
        (string memory func, bool funcOk) = _readString(json, ".transactions[1].function");
        if (!funcOk || !ScriptInputs.equal(func, "setTokenURI(string)")) {
            return ("", "transactions[1] is not the setTokenURI call");
        }
        (address uriTarget, bool uriTargetOk) = _readAddress(json, ".transactions[1].contractAddress");
        if (!uriTargetOk || uriTarget != b.contractAddress) {
            return ("", "transactions[1] did not call the deployed contract");
        }
        (string memory hash, bool hashOk) = _readString(json, ".transactions[1].hash");
        if (!hashOk) return ("", "transactions[1] has no hash");
        return (hash, "");
    }

    /// @dev `transactions[1]` must be the successful `setTokenURI` call to
    /// the deployed contract, and `receipts[1]` its mined receipt: the token
    /// URI the record names was set on the contract the record names.
    function _readTokenUriTransaction(string memory json, Broadcast memory b)
        private
        pure
        returns (Broadcast memory, string memory problem)
    {
        (string memory uriTxHash, string memory callProblem) = _readUriCall(json, b);
        if (bytes(callProblem).length != 0) return (b, callProblem);
        bool ok;
        (b.tokenUri, ok) = _readString(json, ".transactions[1].arguments[0]");
        if (!ok || bytes(b.tokenUri).length == 0) return (b, "transactions[1] has no token URI argument");
        (string memory status, bool statusOk) = _readString(json, ".receipts[1].status");
        if (!statusOk) {
            return (b, "the setTokenURI transaction has no receipt yet; rerun the command with --resume");
        }
        if (!ScriptInputs.equal(status, "0x1")) return (b, "the setTokenURI transaction failed on-chain");
        (string memory receiptHash, bool receiptHashOk) = _readString(json, ".receipts[1].transactionHash");
        if (!receiptHashOk || !ScriptInputs.equal(receiptHash, uriTxHash)) {
            return (b, "receipts[1] does not match transactions[1]");
        }
        return (b, "");
    }

    /// @dev The deploy script broadcasts exactly two transactions; a third
    /// means the file describes something else.
    function _readNoMoreTransactions(string memory json) private pure returns (string memory problem) {
        (, bool ok) = _readString(json, ".transactions[2].transactionType");
        if (ok) return "the broadcast holds more than the two deployment transactions";
        return "";
    }

    /// @dev Reads only the record's deployment transaction and block, without
    /// the full validation: a run that may replace the record must not depend
    /// on the old contents still validating (a pinned version bump
    /// invalidates committed records), and force never reads the file at all.
    function _recordHead(string memory file)
        private
        view
        returns (string memory transactionHash, uint256 deployBlock, bool readable)
    {
        string memory json = vm.readFile(file);
        (string memory hash, bool hashOk) = _readString(json, ".transactionHash");
        (uint256 blockNumber, bool blockOk) = _readUint(json, ".deployBlock");
        if (hashOk && bytes(hash).length == 66 && blockOk && blockNumber > 0) {
            return (hash, blockNumber, true);
        }
        return ("", 0, false);
    }

    /// @notice Writes the record and re-validates it with the same check CI
    /// runs on the committed files, so nothing unreadable is ever written.
    function _writeDeploymentFile(
        Config memory c,
        Broadcast memory b,
        address contractAddress,
        string memory deploymentFile
    ) internal {
        (string memory compiler, string memory evm) = Deployments.versions(vm);
        string memory json = string.concat(
            "{\n",
            '  "chainId": ',
            vm.toString(c.chainId),
            ",\n",
            '  "name": "',
            c.chainName,
            '",\n',
            '  "address": "',
            vm.toString(contractAddress),
            '",\n'
        );
        json = string.concat(
            json,
            '  "deployBlock": ',
            vm.toString(b.deployBlock),
            ",\n",
            '  "transactionHash": "',
            b.transactionHash,
            '",\n'
        );
        json = string.concat(json, '  "gitCommit": "', c.gitCommit, '",\n', '  "compilerVersion": "', compiler, '",\n');
        json = string.concat(json, '  "evmVersion": "', evm, '",\n', '  "admin": "', vm.toString(c.admin), '",\n');
        json = string.concat(
            json, '  "minter": "', vm.toString(c.minter), '",\n', '  "tokenUri": "', c.tokenUri, '"\n', "}"
        );
        vm.writeFile(deploymentFile, json);

        Deployments.Deployment memory written = Deployments.parseFile(vm, deploymentFile);
        ScriptInputs.check(written.chainId == c.chainId, "the written record has the wrong chain id");
        ScriptInputs.check(
            written.contractAddress == contractAddress, "the written record has the wrong contract address"
        );
        ScriptInputs.check(written.deployBlock == b.deployBlock, "the written record has the wrong deploy block");
        ScriptInputs.check(
            ScriptInputs.equal(written.transactionHash, b.transactionHash),
            "the written record has the wrong transaction hash"
        );
        ScriptInputs.check(
            ScriptInputs.equal(written.gitCommit, c.gitCommit), "the written record has the wrong git commit"
        );
        ScriptInputs.check(written.admin == c.admin, "the written record has the wrong admin");
        ScriptInputs.check(written.minter == c.minter, "the written record has the wrong minter");
        ScriptInputs.check(
            ScriptInputs.equal(written.tokenUri, c.tokenUri), "the written record has the wrong token URI"
        );
    }

    /// @notice The state a fresh deployment must be in, checked on the
    /// simulation before broadcasting and on the chain before recording.
    function _assertDeployedState(ProofOfVisit pov, Config memory c) internal view {
        bytes32 adminRole = pov.DEFAULT_ADMIN_ROLE();
        bytes32 minterRole = pov.MINTER_ROLE();

        _requireDeployedState(pov.hasRole(adminRole, c.admin), "the admin does not hold DEFAULT_ADMIN_ROLE");
        _requireDeployedState(pov.hasRole(minterRole, c.minter), "the minter does not hold MINTER_ROLE");
        _requireDeployedState(!pov.hasRole(minterRole, c.admin), "the admin must not hold MINTER_ROLE");
        _requireDeployedState(!pov.hasRole(adminRole, c.minter), "the minter must not hold DEFAULT_ADMIN_ROLE");
        _requireDeployedState(pov.totalMinted() == 0, "tokens were minted before the deployment was recorded");
        // A fresh deployment mints nothing until the admin opens the day's
        // cap; a contract that already has one is not a fresh deployment.
        _requireDeployedState(pov.dailyCap() == 0, "the daily cap is not the fresh deployment's 0");
        // The interfaces the site and marketplaces rely on: ERC-721 and its
        // metadata extension, ERC-5192 (soulbound), ERC-4906 (metadata
        // refresh), AccessControl and ERC-165 itself. ERC-4906 declares events
        // only, so its id is the constant fixed by that EIP, not a computed
        // one; see ProofOfVisit.ERC4906_INTERFACE_ID.
        _requireDeployedState(pov.supportsInterface(type(IERC721).interfaceId), "ERC-721 is not supported");
        _requireDeployedState(
            pov.supportsInterface(type(IERC721Metadata).interfaceId), "ERC-721 metadata is not supported"
        );
        _requireDeployedState(pov.supportsInterface(type(IERC5192).interfaceId), "ERC-5192 is not supported");
        _requireDeployedState(pov.supportsInterface(bytes4(0x49064906)), "ERC-4906 is not supported");
        _requireDeployedState(pov.supportsInterface(type(IAccessControl).interfaceId), "AccessControl is not supported");
        _requireDeployedState(pov.supportsInterface(type(IERC165).interfaceId), "ERC-165 is not supported");
    }

    /// @dev Refuses a fresh-state check with the named error, so a refusal
    /// points at the contract state rather than at an input check.
    function _requireDeployedState(bool ok, string memory check) private pure {
        if (!ok) revert DeployedStateMismatch(check);
    }

    /// @dev JSON reads that may fail: every miss makes the broadcast
    /// unusable, and the caller reports it as the reason.
    function _readString(string memory json, string memory path) private pure returns (string memory, bool) {
        try vm.parseJsonString(json, path) returns (string memory value) {
            return (value, true);
        } catch {
            return ("", false);
        }
    }

    function _readAddress(string memory json, string memory path) private pure returns (address, bool) {
        try vm.parseJsonAddress(json, path) returns (address value) {
            return (value, true);
        } catch {
            return (address(0), false);
        }
    }

    function _readUint(string memory json, string memory path) private pure returns (uint256, bool) {
        try vm.parseJsonUint(json, path) returns (uint256 value) {
            return (value, true);
        } catch {
            return (0, false);
        }
    }

    /// @dev Receipts quote numbers as hex strings ("0x1"); parse them the way
    /// `vm.parseUint` does, never the coercing `parseJson*` reads.
    function _parseUint(string memory value) private pure returns (uint256, bool) {
        try vm.parseUint(value) returns (uint256 parsed) {
            return (parsed, true);
        } catch {
            return (0, false);
        }
    }
}
