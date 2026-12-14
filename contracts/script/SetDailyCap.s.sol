// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {Deployments} from "./Deployments.sol";
import {ScriptInputs} from "./ScriptInputs.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @title SetDailyCap
/// @notice Sets the day's mint cap, on any chain with a recorded deployment:
///
/// ```console
/// forge script script/SetDailyCap.s.sol --rpc-url <alias> --account <keystore> --broadcast
/// ```
///
/// `POV_DAILY_CAP` holds the new cap, a plain decimal number. The signer must
/// be the deployment's admin, and the contract enforces it (`setDailyCap` is
/// restricted to `DEFAULT_ADMIN_ROLE`, which fails the simulation for a wrong
/// account before anything is broadcast). 0 is a deliberate pause: a fresh
/// deployment mints nothing until this script opens claims, and 0 doubles as
/// the emergency brake while a relayer key is being rotated.
/// @dev Reads the contract from `deployments/<chainId>.json`; the chain comes
/// from `block.chainid`. A cap below the mints already made today holds until
/// the next UTC day begins; the deployment file is not rewritten: it records
/// the deployment, not the later operations.
contract SetDailyCap is Script {
    function run() external {
        uint256 cap = ScriptInputs.dailyCap(vm);
        string memory deploymentFile = string.concat("deployments/", vm.toString(block.chainid), ".json");
        _run(deploymentFile, cap);
    }

    /// @notice Public so the tests can drive the change with their own
    /// deployment files.
    /// @param deploymentFile The chain's `deployments/<chainId>.json`.
    /// @param cap The new daily cap, from `POV_DAILY_CAP`.
    function _run(string memory deploymentFile, uint256 cap) public {
        if (!vm.exists(deploymentFile)) revert ScriptInputs.MissingDeployment(deploymentFile);
        Deployments.Deployment memory deployment = Deployments.parseFile(vm, deploymentFile);

        ProofOfVisit pov = ProofOfVisit(deployment.contractAddress);

        vm.startBroadcast();
        pov.setDailyCap(cap);
        vm.stopBroadcast();

        ScriptInputs.check(pov.dailyCap() == cap, "the daily cap was not set");

        console.log("Daily mint cap set to", cap);
        console.log("On chain", block.chainid, "at", address(pov));
        console.log("0 pauses minting; a lower cap holds until the next UTC day.");
    }
}
