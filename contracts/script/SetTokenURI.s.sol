// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {Deployments} from "./Deployments.sol";
import {ScriptInputs} from "./ScriptInputs.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @title SetTokenURI
/// @notice Sets the metadata URI shared by every token, on any chain with a
/// recorded deployment:
///
/// ```console
/// forge script script/SetTokenURI.s.sol --rpc-url <alias> --account <keystore> --broadcast
/// ```
///
/// `POV_TOKEN_URI` holds the new URI (validated like the deploy script
/// validates it). The signer must be the deployment's admin, and the
/// contract enforces it (`setTokenURI` is restricted to `DEFAULT_ADMIN_ROLE`,
/// which fails the simulation for a wrong account before anything is
/// broadcast). The call emits `TokenURIUpdated` and the ERC-4906
/// `BatchMetadataUpdate`, so marketplaces refresh their cache.
/// @dev Reads the contract from `deployments/<chainId>.json`; the chain comes
/// from `block.chainid`. `tokenURI(uint256)` only answers for a minted token,
/// so the script cannot read the URI back before the first mint; the
/// broadcast reverting would stop the transaction, and the simulation
/// proves the call succeeds. The deployment file keeps the URI recorded at
/// deployment time and is not rewritten.
contract SetTokenURI is Script {
    function run() external {
        string memory uri = ScriptInputs.tokenUri(vm);
        string memory deploymentFile = string.concat("deployments/", vm.toString(block.chainid), ".json");
        _run(deploymentFile, uri);
    }

    /// @notice Public so the tests can drive the change with their own
    /// deployment files.
    /// @param deploymentFile The chain's `deployments/<chainId>.json`.
    /// @param uri The new metadata URI, from `POV_TOKEN_URI`.
    function _run(string memory deploymentFile, string memory uri) public {
        if (!vm.exists(deploymentFile)) revert ScriptInputs.MissingDeployment(deploymentFile);
        if (!Deployments.isTokenUri(uri)) {
            revert ScriptInputs.InvalidInput(
                "POV_TOKEN_URI", "must start with ipfs://, https:// or ar:// and contain no whitespace"
            );
        }
        Deployments.Deployment memory deployment = Deployments.parseFile(vm, deploymentFile);

        ProofOfVisit pov = ProofOfVisit(deployment.contractAddress);

        vm.startBroadcast();
        pov.setTokenURI(uri);
        vm.stopBroadcast();

        console.log("Token URI set to:", uri);
        console.log("On chain", block.chainid, "at", address(pov));
        console.log("TokenURIUpdated and BatchMetadataUpdate told marketplaces to refresh.");
        console.log("deployments/<chainId>.json still records the URI set at deployment.");
    }
}
