// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {Deployments} from "./Deployments.sol";
import {ScriptInputs} from "./ScriptInputs.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @title RevokeMinter
/// @notice Revokes `MINTER_ROLE` from a relayer wallet, on any chain with a
/// recorded deployment:
///
/// ```console
/// forge script script/RevokeMinter.s.sol --rpc-url <alias> --account <keystore> --broadcast
/// ```
///
/// `POV_MINTER` holds the address to revoke. The signer must be the
/// deployment's admin, and the contract enforces it (`revokeRole` is
/// restricted to `DEFAULT_ADMIN_ROLE`, which fails the simulation for a wrong
/// account before anything is broadcast). Grant the new relayer with
/// `GrantMinter` first: this script cannot see how many minters are left, and
/// a chain with no minter can no longer mint.
/// @dev Reads the contract from `deployments/<chainId>.json`; the chain comes
/// from `block.chainid`. The deployment file keeps the values recorded at
/// deployment time and is not rewritten.
contract RevokeMinter is Script {
    /// @notice `POV_MINTER` does not hold `MINTER_ROLE`, so there is nothing
    /// to revoke.
    /// @param target The address that was asked for.
    error NotAMinter(address target);

    function run() external {
        address target = ScriptInputs.minter(vm);
        string memory deploymentFile = string.concat("deployments/", vm.toString(block.chainid), ".json");
        _run(deploymentFile, target);
    }

    /// @notice Public so the tests can drive the rotation with their own
    /// deployment files.
    /// @param deploymentFile The chain's `deployments/<chainId>.json`.
    /// @param target The relayer address to revoke, from `POV_MINTER`.
    function _run(string memory deploymentFile, address target) public {
        if (!vm.exists(deploymentFile)) revert ScriptInputs.MissingDeployment(deploymentFile);
        if (target == address(0)) {
            revert ScriptInputs.InvalidInput("POV_MINTER", "must not be the zero address");
        }
        Deployments.Deployment memory deployment = Deployments.parseFile(vm, deploymentFile);

        ProofOfVisit pov = ProofOfVisit(deployment.contractAddress);
        bytes32 minterRole = pov.MINTER_ROLE();
        if (!pov.hasRole(minterRole, target)) revert NotAMinter(target);

        vm.startBroadcast();
        pov.revokeRole(minterRole, target);
        vm.stopBroadcast();

        ScriptInputs.check(!pov.hasRole(minterRole, target), "MINTER_ROLE was not revoked");

        console.log("Revoked MINTER_ROLE from", target);
        console.log("On chain", block.chainid, "at", address(pov));
        console.log("The wallet can no longer mint. Confirm the new relayer is");
        console.log("granted before retiring this one for good.");
    }
}
