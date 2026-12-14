// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Vm} from "forge-std/Vm.sol";
import {Deployments} from "./Deployments.sol";

/// @title ScriptInputs
/// @notice The environment variables the ProofOfVisit scripts read, checked
/// the way the deployment check checks its files: every failure names the
/// variable, and the script refuses to run on an input it cannot use.
/// @dev These are addresses, URIs and a chain name, never secrets: keys stay
/// in Foundry's keystore (`--account`) or on a ledger (`--ledger`), so no
/// private key is ever read from the environment.
library ScriptInputs {
    /// @notice The variable is unset or empty.
    /// @param name The environment variable's name.
    error MissingInput(string name);

    /// @notice The variable is set but its value cannot be used.
    /// @param name The environment variable's name.
    /// @param value The unusable value.
    error InvalidInput(string name, string value);

    /// @notice `POV_ADMIN` and `POV_MINTER` name the same address. The admin
    /// manages roles and must never be able to mint, and the relayer must
    /// never manage roles.
    error AdminIsMinter();

    /// @notice No deployment is recorded for this chain, so there is no
    /// contract to operate on. Run the deploy script first.
    /// @param file The expected `deployments/<chainId>.json` path.
    error MissingDeployment(string file);

    /// @notice The git commit the scripts record could not be read.
    /// @param reason What to do about it.
    error GitCommitUnavailable(string reason);

    /// @notice `git rev-parse HEAD` did not answer a 40-character lowercase
    /// hex commit, so nothing is recorded.
    /// @param output The raw output.
    error InvalidGitCommit(bytes output);

    /// @notice `git status --porcelain` found uncommitted changes in the
    /// source the deployed bytecode is built from, so the record would name
    /// a commit whose source is not the bytecode on-chain. Commit or stash
    /// first.
    /// @param output The status output naming the files.
    error DirtyWorkingTree(bytes output);

    /// @notice A script's post-condition did not hold after the broadcast it
    /// simulated; nothing is broadcast and nothing is recorded.
    /// @param check The check that failed.
    error OperationCheckFailed(string check);

    /// @notice The admin the deployment scripts record and roles are managed
    /// with, from `POV_ADMIN`.
    function admin(Vm vm) internal view returns (address) {
        return _address(vm, "POV_ADMIN");
    }

    /// @notice The relayer allowed to mint, from `POV_MINTER`. The deploy
    /// script grants it `MINTER_ROLE`; `GrantMinter` and `RevokeMinter` use it
    /// as the address a rotation grants or revokes.
    function minter(Vm vm) internal view returns (address) {
        return _address(vm, "POV_MINTER");
    }

    /// @notice The metadata URI, from `POV_TOKEN_URI`: the same shape the
    /// deployment files accept, so it can be recorded unchanged.
    function tokenUri(Vm vm) internal view returns (string memory) {
        string memory value = vm.envOr("POV_TOKEN_URI", string(""));
        if (bytes(value).length == 0) revert MissingInput("POV_TOKEN_URI");
        if (!Deployments.isTokenUri(value)) {
            revert InvalidInput("POV_TOKEN_URI", "must start with ipfs://, https:// or ar:// and contain no whitespace");
        }
        _requireJsonSafe("POV_TOKEN_URI", value);
        return value;
    }

    /// @notice The chain name written to the deployment file, from
    /// `POV_CHAIN_NAME`; the site only reads it for a chain its chain library
    /// does not know.
    /// @dev Unset or empty falls back to "Chain <id>", so the name never
    /// blocks a deployment.
    function chainName(Vm vm, uint256 chainId) internal view returns (string memory) {
        string memory value = vm.envOr("POV_CHAIN_NAME", string(""));
        if (bytes(value).length == 0) return string.concat("Chain ", vm.toString(chainId));
        _requireJsonSafe("POV_CHAIN_NAME", value);
        return value;
    }

    /// @notice The day's mint cap, from `POV_DAILY_CAP`: the value
    /// `SetDailyCap` writes on-chain. A plain decimal number only — no
    /// sign, no hex, no whitespace — because it is an operator's choice, not
    /// a parsed artifact, and 0 is valid: it pauses minting.
    function dailyCap(Vm vm) internal view returns (uint256) {
        string memory name = "POV_DAILY_CAP";
        string memory value = vm.envOr(name, string(""));
        if (bytes(value).length == 0) revert MissingInput(name);
        for (uint256 i = 0; i < bytes(value).length; i++) {
            bytes1 char = bytes(value)[i];
            if (char < 0x30 || char > 0x39) revert InvalidInput(name, value);
        }
        try vm.parseUint(value) returns (uint256 cap) {
            return cap;
        } catch {
            revert InvalidInput(name, value);
        }
    }

    /// @notice Whether `POV_FORCE_REDEPLOY` is exactly "true", the only value
    /// that overrides a recorded deployment.
    function force(Vm vm) internal view returns (bool) {
        return equal(vm.envOr("POV_FORCE_REDEPLOY", string("")), "true");
    }

    /// @notice The full commit the deployed bytecode is built from, read with
    /// `git rev-parse HEAD`. FFI is disabled unless `forge script` runs with
    /// `--ffi`; the deploy command documents the flag.
    function gitCommit(Vm vm) internal returns (string memory) {
        string[] memory command = new string[](3);
        command[0] = "git";
        command[1] = "rev-parse";
        command[2] = "HEAD";
        try vm.ffi(command) returns (bytes memory output) {
            return gitCommitFrom(output);
        } catch {
            revert GitCommitUnavailable("FFI is disabled: run forge script with --ffi so the script can read the git commit");
        }
    }

    /// @notice Normalizes and validates `git rev-parse HEAD` output: exactly
    /// 40 lowercase hex characters, with the trailing newline dropped.
    /// @dev `vm.ffi` hex-decodes stdout when it is valid hex text, and a git
    /// commit is exactly that, so the commit usually arrives as 20 raw bytes
    /// instead of 40 characters. Both shapes are accepted; anything else is
    /// refused.
    function gitCommitFrom(bytes memory output) internal pure returns (string memory) {
        if (output.length == 20) return _hexString(output);
        uint256 length = output.length;
        if (length > 0 && output[length - 1] == 0x0a) length--;
        if (length != 40) revert InvalidGitCommit(output);
        for (uint256 i = 0; i < length; i++) {
            bytes1 char = output[i];
            bool digit = char >= 0x30 && char <= 0x39; // 0-9
            bool lowerHex = char >= 0x61 && char <= 0x66; // a-f
            if (!digit && !lowerHex) revert InvalidGitCommit(output);
        }
        bytes memory commit = new bytes(40);
        for (uint256 i = 0; i < 40; i++) {
            commit[i] = output[i];
        }
        return string(commit);
    }

    /// @notice Refuses a working tree with uncommitted changes in the source
    /// the bytecode is built from: the contract, its libraries, the compiler
    /// pin and the remappings. FFI is disabled unless `forge script` runs
    /// with `--ffi`, like `gitCommit`.
    function requireCleanTree(Vm vm) internal {
        string[] memory command = new string[](8);
        command[0] = "git";
        command[1] = "status";
        command[2] = "--porcelain";
        command[3] = "--";
        command[4] = "src";
        command[5] = "lib";
        command[6] = "foundry.toml";
        command[7] = "remappings.txt";
        try vm.ffi(command) returns (bytes memory output) {
            requireCleanTreeFrom(output);
        } catch {
            revert GitCommitUnavailable("FFI is disabled: run forge script with --ffi so the script can check the working tree");
        }
    }

    /// @notice Refuses `git status --porcelain` output that names any file:
    /// empty (or whitespace-only) means the tree is clean. Split from
    /// `requireCleanTree` so the refusal can be tested without FFI, like
    /// `gitCommitFrom`.
    /// @dev A porcelain line always holds a space between the status and
    /// the path, so the output is never valid hex text and `vm.ffi` hands it
    /// over as the bytes git printed.
    function requireCleanTreeFrom(bytes memory output) internal pure {
        for (uint256 i = 0; i < output.length; i++) {
            bytes1 char = output[i];
            if (char != 0x20 && char != 0x09 && char != 0x0a && char != 0x0d) {
                revert DirtyWorkingTree(output);
            }
        }
    }

    /// @dev 20 raw bytes to their 40-character lowercase hex spelling.
    function _hexString(bytes memory raw) private pure returns (string memory) {
        bytes memory alphabet = "0123456789abcdef";
        bytes memory out = new bytes(40);
        for (uint256 i = 0; i < raw.length; i++) {
            out[i * 2] = alphabet[uint8(raw[i]) >> 4];
            out[i * 2 + 1] = alphabet[uint8(raw[i]) & 0x0f];
        }
        return string(out);
    }

    /// @notice Refuses an admin that is also the minter, at deploy time and
    /// in every later operation.
    function requireAdminIsNotMinter(address adminAddress, address minterAddress) internal pure {
        if (adminAddress == minterAddress) revert AdminIsMinter();
    }

    /// @notice Refuses an unsatisfied post-condition; used after the calls a
    /// script broadcasts, while the state is still the one that will land
    /// on-chain.
    function check(bool ok, string memory what) internal pure {
        if (!ok) revert OperationCheckFailed(what);
    }

    function startsWith(string memory value, string memory prefix) internal pure returns (bool) {
        bytes memory v = bytes(value);
        bytes memory p = bytes(prefix);
        if (v.length < p.length) return false;
        for (uint256 i = 0; i < p.length; i++) {
            if (v[i] != p[i]) return false;
        }
        return true;
    }

    function equal(string memory a, string memory b) internal pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    function _address(Vm vm, string memory name) private view returns (address) {
        string memory raw = vm.envOr(name, string(""));
        if (bytes(raw).length == 0) revert MissingInput(name);
        try vm.parseAddress(raw) returns (address value) {
            if (value == address(0)) revert InvalidInput(name, "must not be the zero address");
            return value;
        } catch {
            revert InvalidInput(name, raw);
        }
    }

    /// @dev The values are written into JSON files, so a quote, a backslash
    /// or a control character could corrupt the file. Reject them outright
    /// instead of escaping.
    function _requireJsonSafe(string memory name, string memory value) private pure {
        bytes memory raw = bytes(value);
        for (uint256 i = 0; i < raw.length; i++) {
            bytes1 char = raw[i];
            if (char == 0x22 || char == 0x5c || uint8(char) < 0x20) {
                revert InvalidInput(name, "must not contain quotes, backslashes or control characters");
            }
        }
    }
}
