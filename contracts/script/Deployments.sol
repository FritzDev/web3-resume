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
        (string memory expectedCompiler, string memory expectedEvm) = versions(vm);
        uint256 fileChainId = _chainIdFromPath(vm, path);
        string memory json = vm.readFile(path);
        _rejectDuplicateKeys(path, json);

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
        _checkTypes(path, json);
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
        if (!isTokenUri(deployment.tokenUri)) {
            revert InvalidDeployment(path, "tokenUri must start with ipfs://, https:// or ar://");
        }
    }

    /// @notice The pinned compiler and EVM versions from `foundry.toml`,
    /// written into every deployment file.
    /// @dev Also used by the deploy script, so the versions live in one
    /// place. Internal, like every function here: a public library function
    /// would be auto-deployed and linked into the deploy script, adding a
    /// contract and a transaction to every deployment.
    function versions(Vm vm) internal view returns (string memory compiler, string memory evm) {
        string memory toml = vm.readFile(CONFIG);
        compiler = vm.parseTomlString(toml, ".profile.default.solc");
        evm = vm.parseTomlString(toml, ".profile.default.evm_version");
    }

    /// @dev Foundry's `parseJson*` cheatcodes coerce between JSON types: a quoted
    /// number reads as a uint and a number reads as a string. The schema pins
    /// the type of every field, so check the raw token before reading a value.
    function _checkTypes(string memory file, string memory json) private pure {
        _requireNumber(file, json, "chainId");
        _requireNumber(file, json, "deployBlock");
        _requireString(file, json, "name");
        _requireString(file, json, "address");
        _requireString(file, json, "transactionHash");
        _requireString(file, json, "gitCommit");
        _requireString(file, json, "compilerVersion");
        _requireString(file, json, "evmVersion");
        _requireString(file, json, "admin");
        _requireString(file, json, "minter");
        _requireString(file, json, "tokenUri");
    }

    function _requireString(string memory file, string memory json, string memory key) private pure {
        _requireString(file, json, _path(key), key);
    }

    function _requireString(string memory file, string memory json, string[] memory path, string memory label)
        private
        pure
    {
        uint256 start = _valueStart(file, json, path);
        if (start == type(uint256).max || bytes(json)[start] != 0x22) {
            revert InvalidDeployment(file, string.concat(label, " must be a JSON string"));
        }
    }

    function _requireNumber(string memory file, string memory json, string memory key) private pure {
        _requireNumber(file, json, _path(key), key);
    }

    function _requireNumber(string memory file, string memory json, string[] memory path, string memory label)
        private
        pure
    {
        uint256 start = _valueStart(file, json, path);
        if (start == type(uint256).max) {
            revert InvalidDeployment(file, string.concat(label, " must be a JSON number"));
        }
        bytes1 first = bytes(json)[start];
        if (first != 0x2d && (first < 0x30 || first > 0x39)) {
            revert InvalidDeployment(file, string.concat(label, " must be a JSON number"));
        }
    }

    function _path(string memory key) private pure returns (string[] memory path) {
        path = new string[](1);
        path[0] = key;
    }

    function _path(string memory outer, string memory inner) private pure returns (string[] memory path) {
        path = new string[](2);
        path[0] = outer;
        path[1] = inner;
    }

    /// @dev Foundry's serde parser keeps the last of two identical keys while a
    /// scanner finds the first, so a duplicate key could pass the type checks
    /// and still carry a different value. Reject duplicates outright, and fail
    /// closed on malformed JSON instead of letting the scan stall or read out
    /// of bounds before serde sees the file.
    function _rejectDuplicateKeys(string memory file, string memory json) private pure {
        _checkDuplicates(file, bytes(json), 0);
    }

    function _checkDuplicates(string memory file, bytes memory raw, uint256 pos) private pure {
        pos = _skipWhitespace(raw, pos);
        if (pos >= raw.length) revert InvalidDeployment(file, "malformed JSON");
        if (raw[pos] == 0x7b) {
            uint256 objectStart = pos;
            pos = _skipWhitespace(raw, pos + 1);
            if (pos < raw.length && raw[pos] == 0x7d) return;
            while (true) {
                if (pos >= raw.length || raw[pos] != 0x22) revert InvalidDeployment(file, "malformed JSON");
                (string memory key, uint256 afterKey) = _readString(file, raw, pos);
                if (_keyCount(file, raw, objectStart, key) > 1) {
                    revert InvalidDeployment(file, string.concat("duplicate key: ", key));
                }
                pos = _skipWhitespace(raw, afterKey);
                if (pos >= raw.length || raw[pos] != 0x3a) revert InvalidDeployment(file, "malformed JSON");
                uint256 valueStart = _skipWhitespace(raw, pos + 1);
                _checkDuplicates(file, raw, valueStart);
                pos = _skipWhitespace(raw, _skipValue(file, raw, valueStart));
                if (pos >= raw.length) revert InvalidDeployment(file, "malformed JSON");
                if (raw[pos] == 0x2c) {
                    pos = _skipWhitespace(raw, pos + 1);
                    continue;
                }
                if (raw[pos] == 0x7d) return;
                revert InvalidDeployment(file, "malformed JSON");
            }
        } else if (raw[pos] == 0x5b) {
            pos = _skipWhitespace(raw, pos + 1);
            if (pos < raw.length && raw[pos] == 0x5d) return;
            while (true) {
                _checkDuplicates(file, raw, pos);
                pos = _skipWhitespace(raw, _skipValue(file, raw, pos));
                if (pos >= raw.length) revert InvalidDeployment(file, "malformed JSON");
                if (raw[pos] == 0x2c) {
                    pos = _skipWhitespace(raw, pos + 1);
                    continue;
                }
                if (raw[pos] == 0x5d) return;
                revert InvalidDeployment(file, "malformed JSON");
            }
        } else if (raw[pos] != 0x22 && !_isScalarStart(raw[pos])) {
            revert InvalidDeployment(file, "malformed JSON");
        }
    }

    function _keyCount(string memory file, bytes memory raw, uint256 objectStart, string memory wanted)
        private
        pure
        returns (uint256 count)
    {
        uint256 pos = _skipWhitespace(raw, objectStart + 1);
        while (pos < raw.length && raw[pos] != 0x7d) {
            if (raw[pos] != 0x22) revert InvalidDeployment(file, "malformed JSON");
            (string memory key, uint256 afterKey) = _readString(file, raw, pos);
            if (_equal(key, wanted)) count++;
            pos = _skipWhitespace(raw, afterKey);
            if (pos >= raw.length || raw[pos] != 0x3a) revert InvalidDeployment(file, "malformed JSON");
            uint256 valueStart = _skipWhitespace(raw, pos + 1);
            pos = _skipWhitespace(raw, _skipValue(file, raw, valueStart));
            if (pos >= raw.length) return count;
            if (raw[pos] == 0x2c) {
                pos = _skipWhitespace(raw, pos + 1);
            } else if (raw[pos] != 0x7d) {
                revert InvalidDeployment(file, "malformed JSON");
            }
        }
    }

    /// @dev The first byte of a JSON scalar: a digit, `-`, `true`, `false` or `null`.
    function _isScalarStart(bytes1 char) private pure returns (bool) {
        return (char >= 0x30 && char <= 0x39) || char == 0x2d || char == 0x74 || char == 0x66 || char == 0x6e;
    }

    /// @dev Index of the first byte of the value at `path`, or `type(uint256).max`.
    function _valueStart(string memory file, string memory json, string[] memory path) private pure returns (uint256) {
        bytes memory raw = bytes(json);
        uint256 pos = _skipWhitespace(raw, 0);
        for (uint256 depth = 0; depth < path.length; depth++) {
            pos = _objectValueStart(file, raw, pos, path[depth]);
            if (pos == type(uint256).max) return pos;
        }
        return pos;
    }

    /// @dev Find `wanted`'s value in the object that starts at `pos` (a `{`).
    function _objectValueStart(string memory file, bytes memory raw, uint256 pos, string memory wanted)
        private
        pure
        returns (uint256)
    {
        if (pos >= raw.length || raw[pos] != 0x7b) return type(uint256).max;
        pos = _skipWhitespace(raw, pos + 1);
        while (pos < raw.length && raw[pos] != 0x7d) {
            if (raw[pos] != 0x22) return type(uint256).max;
            (string memory key, uint256 afterKey) = _readString(file, raw, pos);
            pos = _skipWhitespace(raw, afterKey);
            if (pos >= raw.length || raw[pos] != 0x3a) return type(uint256).max;
            uint256 valueStart = _skipWhitespace(raw, pos + 1);
            if (_equal(key, wanted)) return valueStart;
            pos = _skipWhitespace(raw, _skipValue(file, raw, valueStart));
            if (pos < raw.length && raw[pos] == 0x2c) pos = _skipWhitespace(raw, pos + 1);
            else if (pos < raw.length && raw[pos] != 0x7d) return type(uint256).max;
        }
        return type(uint256).max;
    }

    function _readString(string memory file, bytes memory raw, uint256 pos)
        private
        pure
        returns (string memory value, uint256 next)
    {
        uint256 start = pos + 1;
        uint256 end = start;
        while (end < raw.length) {
            if (raw[end] == 0x5c) {
                end += 2; // backslash: skip the escaped byte
                continue;
            }
            if (raw[end] == 0x22) break;
            end++;
        }
        if (end >= raw.length || raw[end] != 0x22) revert InvalidDeployment(file, "malformed JSON");

        // Decode the escapes so a key spelled `"cha\u0069nId"` matches `chainId`.
        bytes memory decoded = new bytes(end - start);
        uint256 length = 0;
        uint256 i = start;
        while (i < end) {
            if (raw[i] != 0x5c) {
                decoded[length++] = raw[i++];
                continue;
            }
            i++;
            if (i >= end) revert InvalidDeployment(file, "malformed JSON");
            if (raw[i] == 0x75) {
                if (i + 4 >= end) revert InvalidDeployment(file, "malformed JSON");
                uint256 code = _hex4(file, raw, i + 1);
                i += 5;
                if (code < 0x80) {
                    decoded[length++] = bytes1(uint8(code));
                } else if (code < 0x800) {
                    decoded[length++] = bytes1(uint8(0xc0 | (code >> 6)));
                    decoded[length++] = bytes1(uint8(0x80 | (code & 0x3f)));
                } else {
                    decoded[length++] = bytes1(uint8(0xe0 | (code >> 12)));
                    decoded[length++] = bytes1(uint8(0x80 | ((code >> 6) & 0x3f)));
                    decoded[length++] = bytes1(uint8(0x80 | (code & 0x3f)));
                }
                continue;
            }
            decoded[length++] = _unescape(raw[i++]);
        }

        bytes memory text = new bytes(length);
        for (uint256 j = 0; j < length; j++) {
            text[j] = decoded[j];
        }
        return (string(text), end + 1);
    }

    function _unescape(bytes1 escape) private pure returns (bytes1) {
        if (escape == 0x6e) return 0x0a; // n
        if (escape == 0x74) return 0x09; // t
        if (escape == 0x72) return 0x0d; // r
        if (escape == 0x62) return 0x08; // b
        if (escape == 0x66) return 0x0c; // f
        return escape; // \" \\ \/ and any other escape keep their character
    }

    function _hex4(string memory file, bytes memory raw, uint256 pos) private pure returns (uint256 value) {
        for (uint256 i = 0; i < 4; i++) {
            value = value * 16 + _hexDigit(file, raw[pos + i]);
        }
    }

    function _hexDigit(string memory file, bytes1 char) private pure returns (uint256) {
        if (char >= 0x30 && char <= 0x39) return uint8(char) - 0x30;
        if (char >= 0x61 && char <= 0x66) return uint8(char) - 0x57;
        if (char >= 0x41 && char <= 0x46) return uint8(char) - 0x37;
        revert InvalidDeployment(file, "malformed JSON");
    }

    function _skipValue(string memory file, bytes memory raw, uint256 pos) private pure returns (uint256) {
        pos = _skipWhitespace(raw, pos);
        if (pos >= raw.length) revert InvalidDeployment(file, "malformed JSON");
        bytes1 first = raw[pos];
        if (first == 0x22) {
            (, uint256 next) = _readString(file, raw, pos);
            return next;
        }
        if (first == 0x7b || first == 0x5b) {
            bytes1 close = first == 0x7b ? bytes1(0x7d) : bytes1(0x5d);
            uint256 depth = 0;
            while (pos < raw.length) {
                if (raw[pos] == 0x22) {
                    (, uint256 next) = _readString(file, raw, pos);
                    pos = next;
                    continue;
                }
                if (raw[pos] == first) {
                    depth++;
                } else if (raw[pos] == close) {
                    depth--;
                    if (depth == 0) return pos + 1;
                }
                pos++;
            }
            revert InvalidDeployment(file, "malformed JSON");
        }
        if (!_isScalarStart(first)) revert InvalidDeployment(file, "malformed JSON");
        while (pos < raw.length) {
            bytes1 char = raw[pos];
            if (
                char == 0x2c || char == 0x7d || char == 0x5d || char == 0x20 || char == 0x09 || char == 0x0a
                    || char == 0x0d
            ) {
                break;
            }
            pos++;
        }
        return pos;
    }

    function _skipWhitespace(bytes memory raw, uint256 pos) private pure returns (uint256) {
        while (pos < raw.length) {
            bytes1 char = raw[pos];
            if (char != 0x20 && char != 0x09 && char != 0x0a && char != 0x0d) break;
            pos++;
        }
        return pos;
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
            _requireString(path, json, _path("rpcUrl"), "rpcUrl");
            _requireHttpUrl(vm, path, json, ".rpcUrl", "rpcUrl");
        }
        if (vm.keyExistsJson(json, ".badge")) {
            _requireString(path, json, _path("badge"), "badge");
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
        _requireString(path, json, _path("nativeCurrency", "name"), "nativeCurrency.name");
        _requireString(path, json, _path("nativeCurrency", "symbol"), "nativeCurrency.symbol");
        _requireNumber(path, json, _path("nativeCurrency", "decimals"), "nativeCurrency.decimals");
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
        _requireString(path, json, _path("explorer", "name"), "explorer.name");
        _requireString(path, json, _path("explorer", "url"), "explorer.url");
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

    /// @notice Whether a metadata URI has the shape the schema accepts:
    /// `ipfs://`, `https://` or `ar://` with something after it, and no
    /// whitespace. The scripts use it to validate `POV_TOKEN_URI` before
    /// broadcasting. Internal on purpose: a public library function would be
    /// auto-deployed and linked into the deploy script.
    function isTokenUri(string memory value) internal pure returns (bool) {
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

    /// @dev A `0x`-prefixed hex string of exactly `length` characters, either case.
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
