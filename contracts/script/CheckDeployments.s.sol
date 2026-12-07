// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {Deployments} from "./Deployments.sol";

/// @notice CI step: every `deployments/<chainId>.json` must match the schema.
/// @dev `forge script script/CheckDeployments.s.sol:CheckDeployments`. It reads
/// the files and writes nothing, so no `--broadcast` is needed.
contract CheckDeployments is Script {
    function run() external view {
        uint256 count = Deployments.checkAll(vm);
        console.log(string.concat("Deployments check passed: ", vm.toString(count), " file(s)."));
    }
}
