// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {console2} from "forge-std/console2.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @notice Fork tests: the deploy script deploys the contract on a fork of
/// every chain the site is configured for, and the claim the site will make
/// (mint, transfer-attempt, read) runs against each chain's real state,
/// proving the compiled bytecode and the pinned `evm_version` actually run
/// there.
/// @dev The chains come from `NEXT_PUBLIC_POV_CHAIN_IDS`, the same variable
/// the site reads, and each RPC from `RPC_URL_<chainId>`: no chain id, RPC
/// URL or address is written here, and adding a chain needs no change to
/// this file. A chain without its RPC set is skipped with a message naming
/// the variable to set; with no chain to test the whole test is skipped, so
/// a vacuous pass is never reported. The deployment runs through the real
/// script (`Deploy._run`) so the fork sees exactly what a deployment
/// broadcasts. In a test, broadcast transactions run as Foundry's default
/// sender; that well-known development address is not a secret, and it is
/// funded here because a fork's state does not fund it.
contract ProofOfVisitForkTest is Test {
    address private constant _SIGNER = 0x1804c8AB1F12E6bbf3894d4083f33e07309d1f38;
    string private constant _URI = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

    /// @dev How far behind the chain's tip a fork sits. The public
    /// endpoints are load-balanced: the node that answers `latest` can be
    /// a block or two ahead of the node that answers a state read pinned
    /// to that block's hash, which fails the test with "header for hash
    /// not found" — a CI failure whose rerun passed, so the race is real.
    /// A block this settled is one every node behind the endpoint already
    /// has, and the fork is still the chain's real state, only seconds
    /// older.
    uint256 private constant _SETTLED_BLOCKS = 10;

    function test_theDeployScriptRunsOnEveryConfiguredChain() public {
        string memory configured = vm.envOr("NEXT_PUBLIC_POV_CHAIN_IDS", string(""));
        if (bytes(configured).length == 0) {
            vm.skip(
                true,
                "no chain to fork: set NEXT_PUBLIC_POV_CHAIN_IDS (comma-separated chain ids) and RPC_URL_<chainId>"
            );
        }
        string[] memory chainIds = vm.split(configured, ",");
        uint256 tested;
        for (uint256 i = 0; i < chainIds.length; i++) {
            string memory rpc = vm.envOr(string.concat("RPC_URL_", chainIds[i]), string(""));
            if (bytes(rpc).length == 0) {
                console2.log(string.concat("skipping chain ", chainIds[i], ": RPC_URL_", chainIds[i], " is not set"));
                continue;
            }
            _testTheChain(vm.parseUint(chainIds[i]), rpc);
            tested++;
        }
        if (tested == 0) {
            vm.skip(true, "no configured chain had an RPC_URL_<chainId> set");
        }
    }

    /// @dev One chain's whole claim path, on a fork of its real state.
    function _testTheChain(uint256 chainId, string memory rpc) internal {
        // Fork the chain and prove the endpoint really serves that chain
        // before anything is deployed on it.
        vm.createSelectFork(rpc);
        // `vm.getChainId()` rather than `block.chainid`: forge-lint's
        // environment-read-across-mutation warning.
        assertEq(vm.getChainId(), chainId, "the RPC serves another chain than RPC_URL_<chainId> names");

        // Re-fork behind the tip, on a block every node behind the public
        // endpoint already has (see `_SETTLED_BLOCKS`): reads pinned to
        // the very latest block's hash can hit a node that has not
        // imported it yet. `vm.getBlockNumber()`, not `block.number`:
        // forge-lint's environment-read-across-mutation warning, the same
        // rule `vm.getChainId()` above works around. A chain younger than
        // the settling depth (a fresh local Anvil node has no settled
        // block to fork at) keeps its tip: the subtraction would underflow.
        uint256 tip = vm.getBlockNumber();
        vm.createSelectFork(rpc, tip >= _SETTLED_BLOCKS ? tip - _SETTLED_BLOCKS : tip);

        // The broadcast sender needs a balance on the fork; the local chain
        // funds it, a real one does not.
        vm.deal(_SIGNER, 1 ether);

        // Deploy through the real script, the way a deployment would run:
        // the config is built directly so no environment input and no
        // network is needed beyond the fork.
        Deploy script = new Deploy();
        Deploy.Config memory config = Deploy.Config({
            chainId: chainId,
            admin: _SIGNER,
            minter: makeAddr(string.concat("fork-minter-", vm.toString(chainId))),
            tokenUri: _URI,
            chainName: "Fork Chain",
            force: false,
            gitCommit: "a11ce00000000000000000000000000000000001"
        });
        string memory dir = string.concat("test/.tmp/fork-", vm.toString(chainId));
        if (vm.exists(dir)) vm.removeDir(dir, true);
        vm.createDir(dir, true);
        // A path that does not exist: no broadcast has been recorded, so the
        // script runs its deploy step.
        ProofOfVisit pov = script._run(config, string.concat(dir, "/no-broadcast.json"), string.concat(dir, "/none"));

        // A fresh deployment is paused: the cap starts at 0 and the admin
        // opens claims by setting it, exactly the way SetDailyCap.s.sol
        // will on the live chain.
        address visitor = makeAddr(string.concat("fork-visitor-", vm.toString(chainId)));
        vm.prank(config.minter);
        vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.DailyCapExceeded.selector, 0));
        pov.mint(visitor);
        vm.prank(config.admin);
        pov.setDailyCap(1);

        // Mint through the contract, exactly as the relayer will.
        vm.prank(config.minter);
        uint256 tokenId = pov.mint(visitor);

        // Read back the state the site and marketplaces rely on.
        assertEq(tokenId, 1, "the first token id is 1");
        assertEq(pov.ownerOf(tokenId), visitor, "the visitor owns its token");
        assertEq(pov.balanceOf(visitor), 1, "the visitor holds exactly one token");
        assertTrue(pov.locked(tokenId), "the token is locked");
        assertEq(pov.tokenURI(tokenId), _URI, "the token answers with the deployment's URI");
        assertEq(pov.name(), "Proof of Visit", "the collection name");
        assertEq(pov.symbol(), "POV", "the collection symbol");
        assertEq(pov.totalMinted(), 1, "totalMinted counts the mint");
        assertEq(pov.dailyCap(), 1, "the cap reads back");
        assertEq(pov.mintsToday(), 1, "the day counts the mint");

        // A transfer attempt never moves the token.
        address recipient = makeAddr(string.concat("fork-recipient-", vm.toString(chainId)));
        vm.prank(visitor);
        vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.TransferForbidden.selector, visitor, recipient, tokenId));
        pov.transferFrom(visitor, recipient, tokenId);

        vm.removeDir(dir, true);
    }
}
