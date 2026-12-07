// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Deployments} from "../script/Deployments.sol";

/// @notice The deployment check must accept the committed files and reject a
/// malformed one, so a bad `deployments/<chainId>.json` cannot reach the site.
/// Each test gets its own directory because Forge runs test functions in
/// parallel and `checkAll` reads every file in a directory. The fixtures live
/// under `test/.tmp/`, never in `deployments/` itself: `checkAll` reads that
/// whole directory, so a fixture being created or removed there races the
/// committed-files test and makes it fail with an IO error.
contract DeploymentsTest is Test {
    function test_committedDeploymentsMatchTheSchema() public view {
        Deployments.checkAll(vm);
    }

    function test_parseAcceptsAValidDeployment() public {
        string memory dir = _freshDir("valid");
        string memory path = string.concat(dir, "/31337.json");
        vm.writeFile(path, _validJson(31337, ""));

        Deployments.Deployment memory deployment = Deployments.parseFile(vm, path);

        assertEq(deployment.chainId, 31337);
        assertEq(deployment.name, "Test Chain");
        assertEq(deployment.contractAddress, address(1));
        assertEq(deployment.deployBlock, 1);
        assertEq(deployment.compilerVersion, _solc());
        assertEq(deployment.evmVersion, _evmVersion());
        assertEq(deployment.admin, address(2));
        assertEq(deployment.minter, address(3));
        assertEq(deployment.tokenUri, "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi");

        _cleanup(dir);
    }

    function test_malformedFileInDeploymentsMakesTheCheckFail() public {
        string memory dir = _freshDir("malformed");
        string memory path = string.concat(dir, "/999999.json");
        vm.writeFile(path, '{"name":"Broken"}');

        vm.expectRevert(
            abi.encodeWithSelector(Deployments.InvalidDeployment.selector, _absolute(path), "missing chainId")
        );
        this.checkAll(dir);

        _cleanup(dir);
    }

    function test_chainIdMustMatchTheFileName() public {
        string memory dir = _freshDir("wrong-id");
        string memory path = string.concat(dir, "/31338.json");
        vm.writeFile(path, _validJson(31337, ""));

        vm.expectRevert(
            abi.encodeWithSelector(Deployments.InvalidDeployment.selector, path, "chainId does not match the file name")
        );
        this.parse(path);

        _cleanup(dir);
    }

    function test_unknownFieldFails() public {
        string memory dir = _freshDir("unknown-field");
        string memory path = string.concat(dir, "/31339.json");
        vm.writeFile(path, _validJson(31339, ',"extra":1'));

        vm.expectRevert(abi.encodeWithSelector(Deployments.InvalidDeployment.selector, path, "unknown field: extra"));
        this.parse(path);

        _cleanup(dir);
    }

    function test_emptyOptionalFieldFails() public {
        string memory dir = _freshDir("empty-optional");
        string memory path = string.concat(dir, "/31341.json");
        vm.writeFile(path, _replace(_validJson(31341, ""), '"name":"Test Explorer"', '"name":""'));

        vm.expectRevert(abi.encodeWithSelector(Deployments.InvalidDeployment.selector, path, "explorer.name is empty"));
        this.parse(path);

        _cleanup(dir);
    }

    function test_wrongEvmVersionFails() public {
        string memory dir = _freshDir("wrong-evm");
        string memory path = string.concat(dir, "/31340.json");
        vm.writeFile(path, _replace(_validJson(31340, ""), _evmVersion(), "shanghai"));

        vm.expectRevert(
            abi.encodeWithSelector(
                Deployments.InvalidDeployment.selector, path, string.concat("evmVersion must be ", _evmVersion())
            )
        );
        this.parse(path);

        _cleanup(dir);
    }

    /// @dev `vm.expectRevert` only sees a revert one call frame down, so the
    /// library calls under test are reached through these helpers.
    function checkAll(string memory dir) external view {
        Deployments.checkAll(vm, dir);
    }

    function parse(string memory path) external view returns (Deployments.Deployment memory) {
        return Deployments.parseFile(vm, path);
    }

    function _freshDir(string memory name) internal returns (string memory dir) {
        dir = string.concat("test/.tmp/", name);
        if (vm.exists(dir)) vm.removeDir(dir, true);
        vm.createDir(dir, true);
    }

    function _cleanup(string memory dir) internal {
        if (vm.exists(dir)) vm.removeDir(dir, true);
    }

    function _absolute(string memory path) internal view returns (string memory) {
        return string.concat(vm.projectRoot(), "/", path);
    }

    function _validJson(uint256 chainId, string memory extra) internal view returns (string memory) {
        return string.concat(
            '{"chainId":',
            vm.toString(chainId),
            ',"name":"Test Chain",',
            '"address":"0x0000000000000000000000000000000000000001",',
            '"deployBlock":1,',
            '"transactionHash":"0x0000000000000000000000000000000000000000000000000000000000000001",',
            '"gitCommit":"0000000000000000000000000000000000000001",',
            '"compilerVersion":"',
            _solc(),
            '","evmVersion":"',
            _evmVersion(),
            '",',
            '"admin":"0x0000000000000000000000000000000000000002",',
            '"minter":"0x0000000000000000000000000000000000000003",',
            '"tokenUri":"ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"',
            ',"nativeCurrency":{"name":"Ether","symbol":"ETH","decimals":18}',
            ',"explorer":{"name":"Test Explorer","url":"https://explorer.test"}',
            ',"rpcUrl":"https://rpc.test",',
            '"badge":"--chain-base"',
            extra,
            "}"
        );
    }

    function _solc() internal view returns (string memory) {
        return vm.parseTomlString(vm.readFile("foundry.toml"), ".profile.default.solc");
    }

    function _evmVersion() internal view returns (string memory) {
        return vm.parseTomlString(vm.readFile("foundry.toml"), ".profile.default.evm_version");
    }

    /// @dev Test helper: replace the single occurrence of `from` with `to`.
    function _replace(string memory value, string memory from, string memory to) internal pure returns (string memory) {
        bytes memory source = bytes(value);
        bytes memory needle = bytes(from);
        bytes memory replacement = bytes(to);
        uint256 start = type(uint256).max;
        for (uint256 i = 0; i + needle.length <= source.length; i++) {
            bool found = true;
            for (uint256 j = 0; j < needle.length; j++) {
                if (source[i + j] != needle[j]) {
                    found = false;
                    break;
                }
            }
            if (found) {
                start = i;
                break;
            }
        }
        require(start != type(uint256).max, "replacement target not found");

        bytes memory result = new bytes(source.length - needle.length + replacement.length);
        for (uint256 i = 0; i < start; i++) {
            result[i] = source[i];
        }
        for (uint256 i = 0; i < replacement.length; i++) {
            result[start + i] = replacement[i];
        }
        for (uint256 i = start + needle.length; i < source.length; i++) {
            result[i - needle.length + replacement.length] = source[i];
        }
        return string(result);
    }
}
