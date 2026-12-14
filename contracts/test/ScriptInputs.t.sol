// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Deployments} from "../script/Deployments.sol";
import {ScriptInputs} from "../script/ScriptInputs.sol";

/// @notice The environment variables the scripts read: each rule gets the
/// input that breaks it, and the values the scripts must accept.
/// @dev `vm.setEnv` writes to the environment of the whole forge process,
/// which parallel test functions share, so every env read and write of the
/// suite lives in this one function, in order. The other suites build their
/// configs directly and read no environment.
contract ScriptInputsTest is Test {
    string private constant _URI = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

    function test_theEnvironmentInputsAreReadAndValidatedInOrder() public {
        // --- the values a deployment needs, as the scripts read them ---
        vm.setEnv("POV_ADMIN", "0x0000000000000000000000000000000000000001");
        vm.setEnv("POV_MINTER", "0x0000000000000000000000000000000000000002");
        vm.setEnv("POV_TOKEN_URI", _URI);
        vm.setEnv("POV_CHAIN_NAME", "Test Chain");
        vm.setEnv("POV_FORCE_REDEPLOY", "");
        assertEq(ScriptInputs.admin(vm), 0x0000000000000000000000000000000000000001);
        assertEq(ScriptInputs.minter(vm), 0x0000000000000000000000000000000000000002);
        assertEq(ScriptInputs.tokenUri(vm), _URI);
        assertEq(ScriptInputs.chainName(vm, 84532), "Test Chain");
        assertFalse(ScriptInputs.force(vm), "unset does not force a redeploy");

        // --- POV_ADMIN: missing, zero and malformed are refused ---
        vm.setEnv("POV_ADMIN", "");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.MissingInput.selector, "POV_ADMIN"));
        this.admin();
        vm.setEnv("POV_ADMIN", "0x0000000000000000000000000000000000000000");
        vm.expectRevert(
            abi.encodeWithSelector(ScriptInputs.InvalidInput.selector, "POV_ADMIN", "must not be the zero address")
        );
        this.admin();
        vm.setEnv("POV_ADMIN", "not-an-address");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.InvalidInput.selector, "POV_ADMIN", "not-an-address"));
        this.admin();

        // --- POV_MINTER: missing is refused ---
        vm.setEnv("POV_MINTER", "");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.MissingInput.selector, "POV_MINTER"));
        this.minter();
        vm.setEnv("POV_MINTER", "0x0000000000000000000000000000000000000002");

        // --- POV_TOKEN_URI: https and ar schemes are accepted too ---
        vm.setEnv("POV_TOKEN_URI", "https://example.com/metadata.json");
        assertEq(ScriptInputs.tokenUri(vm), "https://example.com/metadata.json");
        vm.setEnv("POV_TOKEN_URI", "ar://lNn0SqQItW8Ttz8jGQ9GbnT2qfz0QkAJJlWtS31cJzg");
        assertEq(ScriptInputs.tokenUri(vm), "ar://lNn0SqQItW8Ttz8jGQ9GbnT2qfz0QkAJJlWtS31cJzg");

        // --- POV_TOKEN_URI: missing, scheme-less, whitespace, JSON-breaking ---
        vm.setEnv("POV_TOKEN_URI", "");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.MissingInput.selector, "POV_TOKEN_URI"));
        this.tokenUri();
        vm.setEnv("POV_TOKEN_URI", "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi");
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.InvalidInput.selector,
                "POV_TOKEN_URI",
                "must start with ipfs://, https:// or ar:// and contain no whitespace"
            )
        );
        this.tokenUri();
        vm.setEnv("POV_TOKEN_URI", "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi space");
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.InvalidInput.selector,
                "POV_TOKEN_URI",
                "must start with ipfs://, https:// or ar:// and contain no whitespace"
            )
        );
        this.tokenUri();
        vm.setEnv("POV_TOKEN_URI", 'ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"');
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.InvalidInput.selector,
                "POV_TOKEN_URI",
                "must not contain quotes, backslashes or control characters"
            )
        );
        this.tokenUri();
        vm.setEnv("POV_TOKEN_URI", _URI);

        // --- POV_CHAIN_NAME: missing falls back, JSON-breaking is refused ---
        vm.setEnv("POV_CHAIN_NAME", "");
        assertEq(ScriptInputs.chainName(vm, 84532), "Chain 84532");
        vm.setEnv("POV_CHAIN_NAME", 'Test "Chain"');
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.InvalidInput.selector,
                "POV_CHAIN_NAME",
                "must not contain quotes, backslashes or control characters"
            )
        );
        this.chainName();

        // --- POV_FORCE_REDEPLOY: only an exact "true" forces ---
        vm.setEnv("POV_FORCE_REDEPLOY", "true");
        assertTrue(ScriptInputs.force(vm));
        vm.setEnv("POV_FORCE_REDEPLOY", "TRUE");
        assertFalse(ScriptInputs.force(vm), "TRUE does not force a redeploy");
        vm.setEnv("POV_FORCE_REDEPLOY", "yes");
        assertFalse(ScriptInputs.force(vm), "yes does not force a redeploy");

        // --- POV_DAILY_CAP: a plain decimal number, 0 included ---
        vm.setEnv("POV_DAILY_CAP", "100");
        assertEq(ScriptInputs.dailyCap(vm), 100);
        vm.setEnv("POV_DAILY_CAP", "0");
        assertEq(ScriptInputs.dailyCap(vm), 0, "0 is the pause, a valid choice");
        vm.setEnv("POV_DAILY_CAP", "");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.MissingInput.selector, "POV_DAILY_CAP"));
        this.dailyCap();
        // Signs, exponents, hex and whitespace are not plain decimals.
        vm.setEnv("POV_DAILY_CAP", "-1");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.InvalidInput.selector, "POV_DAILY_CAP", "-1"));
        this.dailyCap();
        vm.setEnv("POV_DAILY_CAP", "1e3");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.InvalidInput.selector, "POV_DAILY_CAP", "1e3"));
        this.dailyCap();
        vm.setEnv("POV_DAILY_CAP", "0x10");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.InvalidInput.selector, "POV_DAILY_CAP", "0x10"));
        this.dailyCap();
        vm.setEnv("POV_DAILY_CAP", " 100");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.InvalidInput.selector, "POV_DAILY_CAP", " 100"));
        this.dailyCap();
        // Digits only, but one past the largest uint256: still refused.
        vm.setEnv("POV_DAILY_CAP", "115792089237316195423570985008687907853269984665640564039457584007913129639936");
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.InvalidInput.selector,
                "POV_DAILY_CAP",
                "115792089237316195423570985008687907853269984665640564039457584007913129639936"
            )
        );
        this.dailyCap();
    }

    function test_anAdminWhoIsAlsoTheMinterIsRefused() public {
        vm.expectRevert(ScriptInputs.AdminIsMinter.selector);
        this.requireAdminIsNotMinter(address(1), address(1));
        // Different addresses are the normal case and must pass.
        this.requireAdminIsNotMinter(address(1), address(2));
    }

    function test_checkOnlyRefusesAFalseCondition() public {
        this.check(true, "this holds");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.OperationCheckFailed.selector, "this does not hold"));
        this.check(false, "this does not hold");
    }

    function test_startsWithHandlesAShortValue() public pure {
        assertFalse(ScriptInputs.startsWith("ab", "abc"), "a short value cannot start with a longer prefix");
        assertTrue(ScriptInputs.startsWith("abc", "abc"));
        assertFalse(ScriptInputs.startsWith("abd", "abc"));
    }

    function test_theGitCommitIsTrimmedAndValidated() public pure {
        assertEq(
            ScriptInputs.gitCommitFrom(bytes("a11ce00000000000000000000000000000000001\n")),
            "a11ce00000000000000000000000000000000001"
        );
        assertEq(
            ScriptInputs.gitCommitFrom(bytes("a11ce00000000000000000000000000000000001")),
            "a11ce00000000000000000000000000000000001"
        );
    }

    function test_theGitCommitArrivesHexDecoded() public pure {
        // `vm.ffi` hex-decodes stdout that is valid hex text, and a git commit
        // is exactly that, so the commit usually arrives as 20 raw bytes.
        assertEq(
            ScriptInputs.gitCommitFrom(hex"b1fe94c3425dd95ba991b6f7662542698605549e"),
            "b1fe94c3425dd95ba991b6f7662542698605549e"
        );
    }

    function test_aWrongLengthGitCommitIsRefused() public {
        bytes memory bad = bytes("a11ce00\n");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.InvalidGitCommit.selector, bad));
        this.commitFrom(bad);
    }

    function test_aNonHexGitCommitIsRefused() public {
        // A full 40-character input with one non-hex character: a shorter one
        // is refused for its length and never reaches the character check.
        bytes memory bad = bytes("g000000000000000000000000000000000000000\n");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.InvalidGitCommit.selector, bad));
        this.commitFrom(bad);
        bytes memory upper = bytes("A000000000000000000000000000000000000000\n");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.InvalidGitCommit.selector, upper));
        this.commitFrom(upper);
    }

    function test_theTokenUriRuleMatchesTheDeploymentCheck() public pure {
        // The scripts and the deployment check must agree on what a token URI
        // is, so a URI the deploy script sets is one the check accepts.
        assertTrue(Deployments.isTokenUri(_URI));
        assertFalse(Deployments.isTokenUri("ipfs://"));
        assertFalse(Deployments.isTokenUri("ip"));
    }

    function test_aCleanStatusOutputPassesAndADirtyOneIsRefused() public {
        // `git status --porcelain` output: nothing but whitespace is clean.
        ScriptInputs.requireCleanTreeFrom(bytes(""));
        ScriptInputs.requireCleanTreeFrom(bytes("\n"));

        // A modified or untracked file in the source the bytecode is built
        // from is refused, naming the status output.
        bytes memory dirty = bytes(" M src/ProofOfVisit.sol\n?? lib/forge-std\n");
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.DirtyWorkingTree.selector, dirty));
        this.cleanTreeFrom(dirty);
    }

    function test_theFfiReadsRefuseWhenFfiIsDisabled() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.GitCommitUnavailable.selector,
                "FFI is disabled: run forge script with --ffi so the script can read the git commit"
            )
        );
        this.gitCommit();
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.GitCommitUnavailable.selector,
                "FFI is disabled: run forge script with --ffi so the script can check the working tree"
            )
        );
        this.requireCleanTree();
    }

    // ------------------------------------------------------------------
    // External wrappers: `vm.expectRevert` needs a separate call frame.
    // ------------------------------------------------------------------

    function admin() external view returns (address) {
        return ScriptInputs.admin(vm);
    }

    function minter() external view returns (address) {
        return ScriptInputs.minter(vm);
    }

    function tokenUri() external view returns (string memory) {
        return ScriptInputs.tokenUri(vm);
    }

    function chainName() external view returns (string memory) {
        return ScriptInputs.chainName(vm, 31337);
    }

    function dailyCap() external view returns (uint256) {
        return ScriptInputs.dailyCap(vm);
    }

    function requireAdminIsNotMinter(address admin_, address minter_) external pure {
        ScriptInputs.requireAdminIsNotMinter(admin_, minter_);
    }

    function commitFrom(bytes memory output) external pure returns (string memory) {
        return ScriptInputs.gitCommitFrom(output);
    }

    function cleanTreeFrom(bytes memory output) external pure {
        ScriptInputs.requireCleanTreeFrom(output);
    }

    function gitCommit() external returns (string memory) {
        return ScriptInputs.gitCommit(vm);
    }

    function requireCleanTree() external {
        ScriptInputs.requireCleanTree(vm);
    }

    function check(bool ok, string memory what) external pure {
        ScriptInputs.check(ok, what);
    }
}
