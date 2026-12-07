// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Vm} from "forge-std/Vm.sol";

/// @title Deployments
/// @notice Reads and validates `deployments/<chainId>.json`.
/// @dev The format is `schema/deployment.schema.json`; this library implements
/// the same rules for CI, where no JSON Schema validator is installed. The
/// compiler and EVM versions are read from `foundry.toml` so they are written
/// once. Every failure names the file and the reason.
library Deployments {
    string internal constant DIRECTORY = "deployments";
    string internal constant CONFIG = "foundry.toml";

    struct Deployment {
        uint256 chainId;
        string name;
        address contractAddress;
        uint256 deployBlock;
        string transactionHash;
        string gitCommit;
        string compilerVersion;
        string evmVersion;
        address admin;
        address minter;
        string tokenUri;
    }

    error InvalidDeployment(string file, string reason);

    /// @notice Validate every `deployments/*.json` file.
    /// @return count The number of deployment files checked.
    function checkAll(Vm vm) internal view returns (uint256 count) {
        return checkAll(vm, DIRECTORY);
    }

    /// @notice Validate every `*.json` file in `directory` (tests use their own).
    function checkAll(Vm vm, string memory directory) internal view returns (uint256 count) {
        Vm.DirEntry[] memory entries = vm.readDir(directory);
        for (uint256 i = 0; i < entries.length; i++) {
            Vm.DirEntry memory entry = entries[i];
            if (bytes(entry.errorMessage).length != 0) {
                revert InvalidDeployment(entry.path, entry.errorMessage);
            }
            if (entry.isDir || !_endsWith(entry.path, ".json")) continue;

            parseFile(vm, entry.path);
            count++;
        }
    }

    /// @notice Read and validate one deployment file.
    function parseFile(Vm vm, string memory path) internal view returns (Deployment memory deployment) {
        (string memory expectedCompiler, string memory expectedEvm) = _versions(vm);
        uint256 fileChainId = _chainIdFromPath(vm, path);
        string memory json = vm.readFile(path);

        _requireKey(vm, path, json, "chainId");
        _requireKey(vm, path, json, "name");
        _requireKey(vm, path, json, "address");
        _requireKey(vm, path, json, "deployBlock");
        _requireKey(vm, path, json, "transactionHash");
        _requireKey(vm, path, json, "gitCommit");
        _requireKey(vm, path, json, "compilerVersion");
        _requireKey(vm, path, json, "evmVersion");
        _requireKey(vm, path, json, "admin");
        _requireKey(vm, path, json, "minter");
        _requireKey(vm, path, json, "tokenUri");
        _requireAllowedKeys(vm, path, json);
        _checkOptionalFields(vm, path, json);

        deployment.chainId = vm.parseJsonUint(json, ".chainId");
        if (deployment.chainId != fileChainId) {
            revert InvalidDeployment(path, "chainId does not match the file name");
        }

        deployment.name = vm.parseJsonString(json, ".name");
        if (bytes(deployment.name).length == 0) revert InvalidDeployment(path, "name is empty");

        deployment.contractAddress = _readAddress(vm, path, json, "address");
        deployment.deployBlock = vm.parseJsonUint(json, ".deployBlock");

        deployment.transactionHash = vm.parseJsonString(json, ".transactionHash");
        if (!_isHex(deployment.transactionHash, 66)) {
            revert InvalidDeployment(path, "transactionHash is not a 0x-prefixed 32-byte hash");
        }

        deployment.gitCommit = vm.parseJsonString(json, ".gitCommit");
        if (!_isLowerHex(deployment.gitCommit, 40)) {
            revert InvalidDeployment(path, "gitCommit is not a 40-character lowercase hex commit");
        }

        deployment.compilerVersion = vm.parseJsonString(json, ".compilerVersion");
        if (!_equal(deployment.compilerVersion, expectedCompiler)) {
            revert InvalidDeployment(path, string.concat("compilerVersion must be ", expectedCompiler));
        }

        deployment.evmVersion = vm.parseJsonString(json, ".evmVersion");
        if (!_equal(deployment.evmVersion, expectedEvm)) {
            revert InvalidDeployment(path, string.concat("evmVersion must be ", expectedEvm));
        }

        deployment.admin = _readAddress(vm, path, json, "admin");
        deployment.minter = _readAddress(vm, path, json, "minter");

        deployment.tokenUri = vm.parseJsonString(json, ".tokenUri");
        if (!_isTokenUri(deployment.tokenUri)) {
            revert InvalidDeployment(path, "tokenUri must start with ipfs://, https:// or ar://");
        }
    }

    function _versions(Vm vm) private view returns (string memory compiler, string memory evm) {
        string memory toml = vm.readFile(CONFIG);
        compiler = vm.parseTomlString(toml, ".profile.default.solc");
        evm = vm.parseTomlString(toml, ".profile.default.evm_version");
    }

    function _requireKey(Vm vm, string memory path, string memory json, string memory key) private view {
        if (!vm.keyExistsJson(json, string.concat(".", key))) {
            revert InvalidDeployment(path, string.concat("missing ", key));
        }
    }

    /// @dev The optional fields exist for a chain the site's library does not
    /// know; validate their shape too so the file matches the schema.
    function _checkOptionalFields(Vm vm, string memory path, string memory json) private view {
        if (vm.keyExistsJson(json, ".nativeCurrency")) {
            _checkNativeCurrency(vm, path, json);
        }
        if (vm.keyExistsJson(json, ".explorer")) {
            _checkExplorer(vm, path, json);
        }
        if (vm.keyExistsJson(json, ".rpcUrl")) {
            _requireHttpUrl(vm, path, json, ".rpcUrl", "rpcUrl");
        }
        if (vm.keyExistsJson(json, ".badge")) {
            if (bytes(vm.parseJsonString(json, ".badge")).length == 0) {
                revert InvalidDeployment(path, "badge is empty");
            }
        }
    }

    function _checkNativeCurrency(Vm vm, string memory path, string memory json) private view {
        string[] memory keys = vm.parseJsonKeys(json, ".nativeCurrency");
        for (uint256 i = 0; i < keys.length; i++) {
            string memory key = keys[i];
            if (!_equal(key, "name") && !_equal(key, "symbol") && !_equal(key, "decimals")) {
                revert InvalidDeployment(path, string.concat("unknown field: nativeCurrency.", key));
            }
        }
        _requireNestedKey(vm, path, json, ".nativeCurrency.name", "nativeCurrency.name");
        _requireNestedKey(vm, path, json, ".nativeCurrency.symbol", "nativeCurrency.symbol");
        _requireNestedKey(vm, path, json, ".nativeCurrency.decimals", "nativeCurrency.decimals");
        if (bytes(vm.parseJsonString(json, ".nativeCurrency.name")).length == 0) {
            revert InvalidDeployment(path, "nativeCurrency.name is empty");
        }
        if (bytes(vm.parseJsonString(json, ".nativeCurrency.symbol")).length == 0) {
            revert InvalidDeployment(path, "nativeCurrency.symbol is empty");
        }
        vm.parseJsonUint(json, ".nativeCurrency.decimals");
    }

    function _checkExplorer(Vm vm, string memory path, string memory json) private view {
        string[] memory keys = vm.parseJsonKeys(json, ".explorer");
        for (uint256 i = 0; i < keys.length; i++) {
            string memory key = keys[i];
            if (!_equal(key, "name") && !_equal(key, "url")) {
                revert InvalidDeployment(path, string.concat("unknown field: explorer.", key));
            }
        }
        _requireNestedKey(vm, path, json, ".explorer.name", "explorer.name");
        _requireNestedKey(vm, path, json, ".explorer.url", "explorer.url");
        if (bytes(vm.parseJsonString(json, ".explorer.name")).length == 0) {
            revert InvalidDeployment(path, "explorer.name is empty");
        }
        _requireHttpUrl(vm, path, json, ".explorer.url", "explorer.url");
    }

    function _requireNestedKey(Vm vm, string memory path, string memory json, string memory key, string memory label)
        private
        view
    {
        if (!vm.keyExistsJson(json, key)) revert InvalidDeployment(path, string.concat("missing ", label));
    }

    function _requireHttpUrl(Vm vm, string memory path, string memory json, string memory key, string memory label)
        private
        pure
    {
        string memory value = vm.parseJsonString(json, key);
        if (!_hasNonEmptyRest(value, "https://") && !_hasNonEmptyRest(value, "http://")) {
            revert InvalidDeployment(path, string.concat(label, " must be an http(s) URL"));
        }
        bytes memory raw = bytes(value);
        for (uint256 i = 0; i < raw.length; i++) {
            if (_isWhitespace(raw[i])) {
                revert InvalidDeployment(path, string.concat(label, " must not contain whitespace"));
            }
        }
    }

    /// @dev `schema/deployment.schema.json` has `additionalProperties: false`.
    /// The optional fields are the ones the site's chain registry reads.
    function _requireAllowedKeys(Vm vm, string memory path, string memory json) private pure {
        string[] memory keys = vm.parseJsonKeys(json, ".");
        for (uint256 i = 0; i < keys.length; i++) {
            string memory key = keys[i];
            if (
                !_equal(key, "chainId") && !_equal(key, "name") && !_equal(key, "address")
                    && !_equal(key, "deployBlock") && !_equal(key, "transactionHash") && !_equal(key, "gitCommit")
                    && !_equal(key, "compilerVersion") && !_equal(key, "evmVersion") && !_equal(key, "admin")
                    && !_equal(key, "minter") && !_equal(key, "tokenUri") && !_equal(key, "nativeCurrency")
                    && !_equal(key, "explorer") && !_equal(key, "rpcUrl") && !_equal(key, "badge")
            ) {
                revert InvalidDeployment(path, string.concat("unknown field: ", key));
            }
        }
    }

    function _readAddress(Vm vm, string memory path, string memory json, string memory key)
        private
        pure
        returns (address value)
    {
        string memory text = vm.parseJsonString(json, string.concat(".", key));
        if (!_isHex(text, 42)) {
            revert InvalidDeployment(path, string.concat(key, " is not a 0x-prefixed 40-hex address"));
        }
        value = vm.parseJsonAddress(json, string.concat(".", key));
    }

    /// @dev The file name is the chain id the site looks the deployment up by.
    function _chainIdFromPath(Vm vm, string memory path) private pure returns (uint256) {
        bytes memory raw = bytes(path);
        uint256 start = 0;
        for (uint256 i = 0; i < raw.length; i++) {
            if (raw[i] == 0x2f) start = i + 1; // "/"
        }
        if (!_endsWith(path, ".json") || raw.length - start <= 5) {
            revert InvalidDeployment(path, "file name must be <chainId>.json");
        }

        uint256 end = raw.length - 5;
        bytes memory digits = new bytes(end - start);
        for (uint256 i = start; i < end; i++) {
            if (raw[i] < 0x30 || raw[i] > 0x39) {
                revert InvalidDeployment(path, "file name must be <chainId>.json");
            }
            digits[i - start] = raw[i];
        }
        if (digits.length > 1 && digits[0] == 0x30) {
            revert InvalidDeployment(path, "chain id must not have leading zeros");
        }

        uint256 chainId = vm.parseUint(string(digits));
        if (chainId == 0) revert InvalidDeployment(path, "chain id must be positive");
        return chainId;
    }

    function _isTokenUri(string memory value) private pure returns (bool) {
        bool prefixed = _hasNonEmptyRest(value, "ipfs://") || _hasNonEmptyRest(value, "https://")
            || _hasNonEmptyRest(value, "ar://");
        if (!prefixed) return false;
        bytes memory raw = bytes(value);
        for (uint256 i = 0; i < raw.length; i++) {
            if (_isWhitespace(raw[i])) return false;
        }
        return true;
    }

    function _isWhitespace(bytes1 char) private pure returns (bool) {
        return char == 0x20 || char == 0x09 || char == 0x0a || char == 0x0d;
    }

    function _hasNonEmptyRest(string memory value, string memory prefix) private pure returns (bool) {
        return bytes(value).length > bytes(prefix).length && _startsWith(value, prefix);
    }

    function _startsWith(string memory value, string memory prefix) private pure returns (bool) {
        bytes memory v = bytes(value);
        bytes memory p = bytes(prefix);
        if (v.length < p.length) return false;
        for (uint256 i = 0; i < p.length; i++) {
            if (v[i] != p[i]) return false;
        }
        return true;
    }

    function _endsWith(string memory value, string memory suffix) private pure returns (bool) {
        bytes memory v = bytes(value);
        bytes memory s = bytes(suffix);
        if (v.length < s.length) return false;
        for (uint256 i = 0; i < s.length; i++) {
            if (v[v.length - s.length + i] != s[i]) return false;
        }
        return true;
    }

    /// @dev A lowercase `0x`-prefixed hex string of exactly `length` bytes.
    function _isHex(string memory value, uint256 length) private pure returns (bool) {
        bytes memory raw = bytes(value);
        if (raw.length != length || raw[0] != 0x30 || raw[1] != 0x78) return false;
        for (uint256 i = 2; i < raw.length; i++) {
            if (!_isHexChar(raw[i])) return false;
        }
        return true;
    }

    function _isLowerHex(string memory value, uint256 length) private pure returns (bool) {
        bytes memory raw = bytes(value);
        if (raw.length != length) return false;
        for (uint256 i = 0; i < raw.length; i++) {
            bytes1 char = raw[i];
            bool digit = char >= 0x30 && char <= 0x39;
            bool lower = char >= 0x61 && char <= 0x66;
            if (!digit && !lower) return false;
        }
        return true;
    }

    function _isHexChar(bytes1 char) private pure returns (bool) {
        return (char >= 0x30 && char <= 0x39) || (char >= 0x41 && char <= 0x46) || (char >= 0x61 && char <= 0x66);
    }

    function _equal(string memory a, string memory b) private pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }
}
