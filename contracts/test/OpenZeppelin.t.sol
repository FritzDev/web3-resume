// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// @notice Placeholder until ProofOfVisit lands (#19): proves the pinned
/// OpenZeppelin release compiles with the pinned solc and evm_version.
contract PinnedOpenZeppelinTest is Test {
    function test_openZeppelinCompilesAndDeploys() public {
        PinnedToken token = new PinnedToken();

        assertEq(token.name(), "Proof of Visit");
        assertEq(token.symbol(), "POV");
    }
}

contract PinnedToken is ERC721 {
    constructor() ERC721("Proof of Visit", "POV") {}
}
