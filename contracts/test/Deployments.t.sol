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
    /// @dev Test functions run in parallel with a fresh instance each, so each
    /// one names its scratch directories to stay unique across functions too.
    string private _group;
    uint256 private _case;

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

    function test_parseAcceptsPrettyPrintedFile() public {
        string memory dir = _freshDir("pretty");
        string memory path = string.concat(dir, "/31337.json");
        string memory json = _mutate(_validJson(31337, ""), '{"', '{\n  "');
        json = _mutate(json, ',"', ',\n  "');
        json = _mutate(json, '":', '": ');
        vm.writeFile(path, json);

        Deployments.Deployment memory deployment = Deployments.parseFile(vm, path);

        assertEq(deployment.chainId, 31337);
        assertEq(deployment.name, "Test Chain");

        _cleanup(dir);
    }

    function test_parseAcceptsEscapedKey() public {
        string memory dir = _freshDir("escaped-key");
        string memory path = string.concat(dir, "/31337.json");
        vm.writeFile(path, _mutate(_validJson(31337, ""), '"chainId":', '"cha\\u0069nId":'));

        assertEq(Deployments.parseFile(vm, path).chainId, 31337);

        _cleanup(dir);
    }

    /// @dev The scanner decodes a string before serde reads it, so it must know
    /// every escape serde does: the control escapes and an escaped quote.
    function test_parseDecodesControlEscapes() public {
        string memory dir = _freshDir("escapes");
        string memory path = string.concat(dir, "/31337.json");
        vm.writeFile(path, _mutate(_validJson(31337, ""), '"name":"Test Chain"', '"name":"Na\\nme\\t\\r\\b\\f\\"x"'));

        assertEq(Deployments.parseFile(vm, path).name, "Na\nme\t\r\x08\x0c\"x");

        _cleanup(dir);
    }

    /// @dev A `\u` escape is decoded to the UTF-8 sequence it stands for, for
    /// both the two-byte and the three-byte range, in either hex case.
    function test_parseDecodesUnicodeEscapes() public {
        string memory dir = _freshDir("unicode");
        string memory path = string.concat(dir, "/31337.json");
        vm.writeFile(path, _mutate(_validJson(31337, ""), '"name":"Test Chain"', '"name":"Caf\\u00e9 in \\u20AC"'));

        assertEq(Deployments.parseFile(vm, path).name, unicode"Café in €");

        _cleanup(dir);
    }

    /// @dev A real commit hash has letters in it: the check accepts lower-case
    /// hex, not only digits.
    function test_parseAcceptsAHexCommitWithLetters() public {
        string memory dir = _freshDir("commit-letters");
        string memory path = string.concat(dir, "/31337.json");
        vm.writeFile(
            path,
            _mutate(
                _validJson(31337, ""),
                '"gitCommit":"0000000000000000000000000000000000000001"',
                '"gitCommit":"0123456789abcdef0123456789abcdef01234567"'
            )
        );

        assertEq(Deployments.parseFile(vm, path).gitCommit, "0123456789abcdef0123456789abcdef01234567");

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

    function test_checkAllCountsAValidFile() public {
        string memory dir = _freshDir("check-all-valid");
        vm.writeFile(string.concat(dir, "/31337.json"), _validJson(31337, ""));

        assertEq(this.checkAll(dir), 1);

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
        vm.writeFile(path, _mutate(_validJson(31341, ""), '"name":"Test Explorer"', '"name":""'));

        vm.expectRevert(abi.encodeWithSelector(Deployments.InvalidDeployment.selector, path, "explorer.name is empty"));
        this.parse(path);

        _cleanup(dir);
    }

    function test_wrongEvmVersionFails() public {
        string memory dir = _freshDir("wrong-evm");
        string memory path = string.concat(dir, "/31340.json");
        vm.writeFile(path, _mutate(_validJson(31340, ""), _evmVersion(), "shanghai"));

        vm.expectRevert(
            abi.encodeWithSelector(
                Deployments.InvalidDeployment.selector, path, string.concat("evmVersion must be ", _evmVersion())
            )
        );
        this.parse(path);

        _cleanup(dir);
    }

    /// @dev Every rule in `Deployments` gets a bad input that must fail, so a
    /// regression cannot accept a file the schema rejects.
    function test_rejectsBadFileNames() public {
        _group = "file-names";
        string memory json = _validJson(31337, "");
        _expectInvalidFile("not-json.txt", json, "file name must be <chainId>.json");
        _expectInvalidFile("abc.json", json, "file name must be <chainId>.json");
        _expectInvalidFile("031337.json", json, "chain id must not have leading zeros");
        _expectInvalidFile("0.json", json, "chain id must be positive");
    }

    /// @dev The path is checked before the file is read, so a path too short to
    /// end in `.json` must fail the suffix check itself.
    function test_rejectsShortDeploymentPath() public {
        vm.expectRevert(
            abi.encodeWithSelector(Deployments.InvalidDeployment.selector, "x", "file name must be <chainId>.json")
        );
        this.parse("x");
    }

    function test_rejectsBadTopLevelFields() public {
        _group = "top-level";
        string memory valid = _validJson(31337, "");

        _expectInvalid(_mutate(valid, '"chainId":31337', '"chainId":"31337"'), "chainId must be a JSON number");
        _expectInvalid(_mutate(valid, '"deployBlock":1', '"deployBlock":"1"'), "deployBlock must be a JSON number");
        _expectInvalid(_mutate(valid, '"name":"Test Chain"', '"name":123'), "name must be a JSON string");
        _expectInvalid(_mutate(valid, '"name":"Test Chain"', '"name":""'), "name is empty");
        _expectInvalid(
            _mutate(valid, '"address":"0x0000000000000000000000000000000000000001"', '"address":"not-an-address"'),
            "address is not a 0x-prefixed 40-hex address"
        );
        _expectInvalid(
            _mutate(valid, '"address":"0x0000000000000000000000000000000000000001"', '"address":"0x01"'),
            "address is not a 0x-prefixed 40-hex address"
        );
        _expectInvalid(
            _mutate(
                valid,
                '"address":"0x0000000000000000000000000000000000000001"',
                '"address":"0x000000000000000000000000000000000000000G"'
            ),
            "address is not a 0x-prefixed 40-hex address"
        );
        _expectInvalid(
            _mutate(
                valid,
                '"transactionHash":"0x0000000000000000000000000000000000000000000000000000000000000001"',
                '"transactionHash":"0x01"'
            ),
            "transactionHash is not a 0x-prefixed 32-byte hash"
        );
        _expectInvalid(
            _mutate(
                valid,
                '"transactionHash":"0x0000000000000000000000000000000000000000000000000000000000000001"',
                '"transactionHash":"0x000000000000000000000000000000000000000000000000000000000000000G"'
            ),
            "transactionHash is not a 0x-prefixed 32-byte hash"
        );
        _expectInvalid(
            _mutate(valid, '"gitCommit":"0000000000000000000000000000000000000001"', '"gitCommit":"0x01"'),
            "gitCommit is not a 40-character lowercase hex commit"
        );
        _expectInvalid(
            _mutate(
                valid,
                '"gitCommit":"0000000000000000000000000000000000000001"',
                '"gitCommit":"000000000000000000000000000000000000000A"'
            ),
            "gitCommit is not a 40-character lowercase hex commit"
        );
        _expectInvalid(
            _mutate(
                valid,
                '"gitCommit":"0000000000000000000000000000000000000001"',
                '"gitCommit":"000000000000000000000000000000000000000Z"'
            ),
            "gitCommit is not a 40-character lowercase hex commit"
        );
        _expectInvalid(
            _mutate(valid, '"compilerVersion":"0.8.30"', '"compilerVersion":"0.8.29"'), "compilerVersion must be 0.8.30"
        );
        _expectInvalid(
            _mutate(
                valid,
                '"tokenUri":"ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"',
                '"tokenUri":"bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"'
            ),
            "tokenUri must start with ipfs://, https:// or ar://"
        );
        _expectInvalid(
            _mutate(
                valid,
                '"tokenUri":"ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"',
                '"tokenUri":"ipfs://bafy beig"'
            ),
            "tokenUri must start with ipfs://, https:// or ar://"
        );
    }

    /// @dev The scanner parses the whole file before serde, so each malformed
    /// shape must fail closed on its own. The fixtures that start with `[` or a
    /// stray scalar exercise the top-level branches the object fixtures miss,
    /// and the nested ones sit where the key-count skip leaves them visible.
    function test_rejectsMalformedJson() public {
        _group = "malformed";
        // No value at all, and a truncated object.
        _expectInvalid("", "malformed JSON");
        _expectInvalid("{", "malformed JSON");
        // Object keys: non-string, missing colon, non-string value start.
        _expectInvalid("{a:1}", "malformed JSON");
        _expectInvalid('{"a" 1}', "malformed JSON");
        _expectInvalid('{"a":}', "malformed JSON");
        _expectInvalid('{"a":', "malformed JSON");
        _expectInvalid('{"a":@}', "malformed JSON");
        // Object values: stray bytes and truncation after a value.
        _expectInvalid('{"a":1 x}', "malformed JSON");
        _expectInvalid('{"a":1,}', "malformed JSON");
        _expectInvalid('{"a":1', "malformed JSON");
        _expectInvalid('{"a":1,', "malformed JSON");
        // A malformed key after a good one is caught while counting keys.
        _expectInvalid('{"a":1,b:2}', "malformed JSON");
        _expectInvalid('{"a":1,"b" 2}', "malformed JSON");
        // Arrays, which the format does not use but the scanner still walks.
        _expectInvalid("[", "malformed JSON");
        _expectInvalid("[1", "malformed JSON");
        _expectInvalid("[1,]", "malformed JSON");
        _expectInvalid("[1 x]", "malformed JSON");
        _expectInvalid("[@]", "malformed JSON");
        _expectInvalid('{"a":[}', "malformed JSON");
        _expectInvalid('{"a":[1}', "malformed JSON");
        _expectInvalid('{"a":[1', "malformed JSON");
        _expectInvalid('{"a":[1,2}', "malformed JSON");
        _expectInvalid('{"a":[1,2] "b":3}', "malformed JSON");
        _expectInvalid('{"a":[1,]}', "malformed JSON");
        // A stray element inside a nested array is only seen by the recursion:
        // skipping the array for the key count balances its brackets first.
        _expectInvalid('{"a":[1,@]}', "malformed JSON");
        // The same shapes nested inside an object: the key count scans the
        // object first, so a missing colon or a non-string key is rejected
        // there; inside an array it is the recursion that sees them.
        _expectInvalid('{"a":{"name" 1}}', "malformed JSON");
        _expectInvalid('{"a":{1:2}}', "malformed JSON");
        _expectInvalid('{"a":{"name":"x",}}', "malformed JSON");
        _expectInvalid('{"a":[{"name" 1}]}', "malformed JSON");
        // Strings: the backslash at the buffer's end, and a `\u` escape that is
        // cut short or holds a non-hex digit.
        _expectInvalid('{"name":"abc\\', "malformed JSON");
        _expectInvalid('{"name":"abc', "malformed JSON");
        _expectInvalid('{"a":"\\u12"}', "malformed JSON");
        _expectInvalid('{"a":["\\u12"]}', "malformed JSON");
        _expectInvalid('{"a":"\\uZZZZ"}', "malformed JSON");
    }

    /// @dev The format is an object with no arrays, but the scanner still walks
    /// any container it meets before the schema gets a say.
    function test_rejectsUnexpectedJsonShapes() public {
        _group = "shapes";
        string memory valid = _validJson(31337, "");

        _expectInvalid("{}", "missing chainId");
        _expectInvalid("[]", "missing chainId");
        _expectInvalid("[1]", "missing chainId");
        _expectInvalid("[[]]", "missing chainId");
        _expectInvalid(
            _mutate(valid, '"name":"Test Chain"', '"name":"Test Chain","tags":["a",[1,2],[],{"x":1}]'),
            "unknown field: tags"
        );
        // Empty containers met by the recursion, not only at the top level.
        _expectInvalid(
            _mutate(valid, '"name":"Test Chain"', '"name":"Test Chain","tags":[{},[]]'), "unknown field: tags"
        );
        // An empty rest after each metadata prefix is not a metadata URI.
        _expectInvalid(
            _mutate(
                valid,
                '"tokenUri":"ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"',
                '"tokenUri":"ipfs://"'
            ),
            "tokenUri must start with ipfs://, https:// or ar://"
        );
        _expectInvalid(
            _mutate(
                valid,
                '"tokenUri":"ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"',
                '"tokenUri":"ar://"'
            ),
            "tokenUri must start with ipfs://, https:// or ar://"
        );
    }

    function test_rejectsDuplicateKeys() public {
        _group = "duplicates";
        string memory valid = _validJson(31337, "");
        string memory currency = '"nativeCurrency":{"name":"Ether","symbol":"ETH","decimals":18}';
        string memory explorer = '"explorer":{"name":"Test Explorer","url":"https://explorer.test"}';

        _expectInvalid(_validJson(31337, ',"chainId":31337'), "duplicate key: chainId");
        _expectInvalid(_mutate(valid, '"name":"Test Chain"', '"name":"Test Chain","name":123'), "duplicate key: name");
        _expectInvalid(_mutate(valid, '"name":"Ether"', '"name":"Ether","name":"Ether"'), "duplicate key: name");
        // A duplicate inside a nested object counts like a top-level one.
        _expectInvalid(
            _mutate(valid, currency, '"nativeCurrency":{"name":"Ether","name":"Ether","symbol":"ETH","decimals":18}'),
            "duplicate key: name"
        );
        _expectInvalid(
            _mutate(
                valid,
                explorer,
                '"explorer":{"name":"Test Explorer","url":"https://explorer.test","url":"https://explorer.test"}'
            ),
            "duplicate key: url"
        );
        // An object inside an array is a nested object too.
        _expectInvalid(
            _mutate(valid, '"name":"Test Chain"', '"name":"Test Chain","tags":[{"a":1,"a":2}]'), "duplicate key: a"
        );
    }

    function test_rejectsBadOptionalFields() public {
        _group = "optional";
        string memory valid = _validJson(31337, "");

        _expectInvalid(
            _mutate(valid, '"rpcUrl":"https://rpc.test"', '"rpcUrl":"rpc.test"'), "rpcUrl must be an http(s) URL"
        );
        _expectInvalid(
            _mutate(valid, '"rpcUrl":"https://rpc.test"', '"rpcUrl":"https://rpc .test"'),
            "rpcUrl must not contain whitespace"
        );
        _expectInvalid(_mutate(valid, '"rpcUrl":"https://rpc.test"', '"rpcUrl":123'), "rpcUrl must be a JSON string");
        _expectInvalid(_mutate(valid, '"badge":"--chain-base"', '"badge":""'), "badge is empty");
        _expectInvalid(_mutate(valid, '"badge":"--chain-base"', '"badge":123'), "badge must be a JSON string");
    }

    function test_rejectsBadNativeCurrency() public {
        _group = "native-currency";
        string memory valid = _validJson(31337, "");
        string memory currency = '"nativeCurrency":{"name":"Ether","symbol":"ETH","decimals":18}';

        _expectInvalid(
            _mutate(valid, currency, '"nativeCurrency":{"name":"Ether","symbol":"ETH","decimals":18,"foo":1}'),
            "unknown field: nativeCurrency.foo"
        );
        _expectInvalid(
            _mutate(valid, currency, '"nativeCurrency":{"name":"Ether","symbol":"ETH"}'),
            "missing nativeCurrency.decimals"
        );
        _expectInvalid(
            _mutate(valid, currency, '"nativeCurrency":{"name":"","symbol":"ETH","decimals":18}'),
            "nativeCurrency.name is empty"
        );
        _expectInvalid(
            _mutate(valid, currency, '"nativeCurrency":{"name":"Ether","symbol":"","decimals":18}'),
            "nativeCurrency.symbol is empty"
        );
        _expectInvalid(
            _mutate(valid, currency, '"nativeCurrency":{"name":"Ether","symbol":"ETH","decimals":"18"}'),
            "nativeCurrency.decimals must be a JSON number"
        );
        _expectInvalid(
            _mutate(valid, currency, '"nativeCurrency":{"name":1,"symbol":"ETH","decimals":18}'),
            "nativeCurrency.name must be a JSON string"
        );
        _expectInvalid(_mutate(valid, currency, '"nativeCurrency":{}'), "missing nativeCurrency.name");
    }

    function test_rejectsBadExplorer() public {
        _group = "explorer";
        string memory valid = _validJson(31337, "");
        string memory explorer = '"explorer":{"name":"Test Explorer","url":"https://explorer.test"}';

        _expectInvalid(
            _mutate(valid, explorer, '"explorer":{"name":"Test Explorer","url":"https://explorer.test","foo":1}'),
            "unknown field: explorer.foo"
        );
        _expectInvalid(_mutate(valid, explorer, '"explorer":{"url":"https://explorer.test"}'), "missing explorer.name");
        _expectInvalid(_mutate(valid, explorer, '"explorer":{"name":"Test Explorer"}'), "missing explorer.url");
        _expectInvalid(
            _mutate(valid, explorer, '"explorer":{"name":"Test Explorer","url":"explorer.test"}'),
            "explorer.url must be an http(s) URL"
        );
        _expectInvalid(
            _mutate(valid, explorer, '"explorer":{"name":"Test Explorer","url":"https://explorer .test"}'),
            "explorer.url must not contain whitespace"
        );
        _expectInvalid(
            _mutate(valid, explorer, '"explorer":{"name":1,"url":"https://explorer.test"}'),
            "explorer.name must be a JSON string"
        );
    }

    /// @dev `vm.expectRevert` only sees a revert one call frame down, so the
    /// library calls under test are reached through these helpers.
    function checkAll(string memory dir) external view returns (uint256) {
        return Deployments.checkAll(vm, dir);
    }

    function parse(string memory path) external view returns (Deployments.Deployment memory) {
        return Deployments.parseFile(vm, path);
    }

    function _expectInvalid(string memory json, string memory reason) internal {
        _case++;
        string memory dir = _freshDir(string.concat("bad-", _group, "-", vm.toString(_case)));
        _expectInvalidFile(dir, "31337.json", json, reason);
        _cleanup(dir);
    }

    function _expectInvalidFile(string memory name, string memory json, string memory reason) internal {
        _case++;
        string memory dir = _freshDir(string.concat("bad-", _group, "-", vm.toString(_case)));
        _expectInvalidFile(dir, name, json, reason);
        _cleanup(dir);
    }

    function _expectInvalidFile(string memory dir, string memory name, string memory json, string memory reason)
        internal
    {
        string memory path = string.concat(dir, "/", name);
        vm.writeFile(path, json);
        vm.expectRevert(abi.encodeWithSelector(Deployments.InvalidDeployment.selector, path, reason));
        this.parse(path);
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

    /// @dev `vm.replace` returns its input unchanged when `from` is absent, so
    /// require the mutation to have happened instead of silently testing the
    /// unmodified (valid) JSON.
    function _mutate(string memory value, string memory from, string memory to) internal pure returns (string memory) {
        string memory out = vm.replace(value, from, to);
        require(keccak256(bytes(out)) != keccak256(bytes(value)), "test mutation did not apply");
        return out;
    }
}
