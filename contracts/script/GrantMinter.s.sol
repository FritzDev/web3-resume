// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {Deployments} from "./Deployments.sol";
import {ScriptInputs} from "./ScriptInputs.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @title GrantMinter
/// @notice Grants `MINTER_ROLE` to a new relayer wallet, on any chain with a
/// recorded deployment:
///
/// ```console
/// forge script script/GrantMinter.s.sol --rpc-url <alias> --account <keystore> --broadcast
/// ```
///
/// `POV_MINTER` holds the address to grant. The signer must be the
/// deployment's admin, and the admin is never granted the minter role: the
/// admin manages roles, the relayer mints, and no address does both. A wrong
/// account is refused by the contract itself (`grantRole` is restricted to
/// `DEFAULT_ADMIN_ROLE`), which fails the simulation before anything is
/// broadcast.
/// @dev Reads the contract from `deployments/<chainId>.json`; the chain comes
/// from `block.chainid`. Rotate the relayer by granting the new wallet here
/// and revoking the old one with `RevokeMinter` once it minted its last
/// transaction. The deployment file keeps the values recorded at deployment
/// time and is not rewritten.
contract GrantMinter is Script {
    /// @notice `POV_MINTER` names an admin: the one recorded at deployment,
    /// or whichever address holds `DEFAULT_ADMIN_ROLE` after a rotation. An
    /// admin must never be able to mint.
    /// @param target The address that was asked for.
    error TargetIsAdmin(address target);

    /// @notice `POV_MINTER` already holds `MINTER_ROLE`; the relayer does not
    /// need a second grant.
    /// @param target The address that was asked for.
    error AlreadyMinter(address target);

    function run() external {
        address target = ScriptInputs.minter(vm);
        string memory deploymentFile = string.concat("deployments/", vm.toString(block.chainid), ".json");
        _run(deploymentFile, target);
    }

    /// @notice Public so the tests can drive the rotation with their own
    /// deployment files.
    /// @param deploymentFile The chain's `deployments/<chainId>.json`.
    /// @param target The relayer address to grant, from `POV_MINTER`.
    function _run(string memory deploymentFile, address target) public {
        if (!vm.exists(deploymentFile)) revert ScriptInputs.MissingDeployment(deploymentFile);
        if (target == address(0)) {
            revert ScriptInputs.InvalidInput("POV_MINTER", "must not be the zero address");
        }
        Deployments.Deployment memory deployment = Deployments.parseFile(vm, deploymentFile);

        ProofOfVisit pov = ProofOfVisit(deployment.contractAddress);
        // Cached in locals before the checks: every role getter is an
        // external call (see ProofOfVisit.t.sol for why that matters).
        bytes32 adminRole = pov.DEFAULT_ADMIN_ROLE();
        bytes32 minterRole = pov.MINTER_ROLE();
        // The admin must never mint: neither the one recorded at deployment
        // nor the current DEFAULT_ADMIN_ROLE holder after a rotation.
        if (target == deployment.admin || pov.hasRole(adminRole, target)) {
            revert TargetIsAdmin(target);
        }
        if (pov.hasRole(minterRole, target)) revert AlreadyMinter(target);

        vm.startBroadcast();
        pov.grantRole(minterRole, target);
        vm.stopBroadcast();

        ScriptInputs.check(pov.hasRole(minterRole, target), "MINTER_ROLE was not granted");

        console.log("Granted MINTER_ROLE to", target);
        console.log("On chain", block.chainid, "at", address(pov));
        console.log("The new wallet can mint now; revoke the old relayer with");
        console.log("script/RevokeMinter.s.sol once its last transaction is mined.");
    }
}
