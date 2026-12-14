// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/ERC165.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC4906} from "@openzeppelin/contracts/interfaces/IERC4906.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC5192} from "./IERC5192.sol";

/// @title ProofOfVisit, the resume website's soulbound ERC-721.
/// @notice A free, non-transferable token: one per wallet per chain, the same
/// image and metadata for everyone, minted only by the site's relayer and
/// only within the admin's cap of mints per UTC day. The contract holds no
/// chain-specific logic, so one build runs on every EVM chain the site lists.
/// @dev Implements ERC-721, ERC-5192 (soulbound), ERC-4906 (metadata
/// refresh) and ERC-7572 (contract-level URI) on OpenZeppelin's contracts.
contract ProofOfVisit is IERC5192, IERC4906, ERC721, AccessControl {
    /// @notice The role that mints tokens, held by the site's relayer wallet.
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    /// @dev ERC-4906's interface ID, as fixed by that EIP. ERC-4906 declares
    /// events only, so the interface ID computed from functions would be
    /// 0x00000000; OpenZeppelin ships the same constant in ERC721URIStorage.
    bytes4 private constant ERC4906_INTERFACE_ID = bytes4(0x49064906);

    /// @dev The number of tokens ever minted. Token ids are sequential and
    /// start at 1, so this is also the highest minted id.
    uint256 private _totalMinted;

    /// @dev The metadata URI shared by every token, set by the admin.
    string private _tokenURI;

    /// @dev The collection-level URI marketplaces ask for, set by the admin.
    string private _contractURI;

    /// @dev The maximum mints per UTC day, set by the admin. 0 pauses
    /// minting: a fresh deployment mints nothing until the admin opens
    /// claims, and 0 doubles as the emergency brake.
    uint256 private _dailyCap;

    /// @dev The UTC day (`block.timestamp / 1 days`) `_dayMinted` counts.
    /// The counter resets lazily, on the first mint of a new day.
    uint256 private _currentDay;

    /// @dev The mints of `_currentDay`.
    uint256 private _dayMinted;

    /// @notice Emitted when the admin sets the metadata URI shared by every
    /// token.
    /// @param uri The new metadata URI.
    event TokenURIUpdated(string uri);

    /// @notice Emitted when the admin sets the collection-level URI.
    /// @dev Argument-less, the signature ERC-7572 standardizes, so
    /// marketplaces and indexers watching for that event refresh the
    /// collection page on it.
    event ContractURIUpdated();

    /// @notice Emitted when the admin sets the day's mint cap.
    /// @param cap The new cap; 0 pauses minting.
    event DailyCapUpdated(uint256 cap);

    /// @notice The constructor's admin is the zero address.
    error ZeroAdmin();

    /// @notice The constructor's minter, the relayer, is the zero address.
    error ZeroMinter();

    /// @notice `mint` was called with the zero address as its recipient.
    error ZeroMintRecipient();

    /// @notice The wallet already holds a token on this chain; one per wallet
    /// per chain.
    /// @param wallet The wallet that already holds a token.
    error AlreadyClaimed(address wallet);

    /// @notice A token that exists can never move: minting is the only
    /// ownership change the contract allows.
    /// @param from The token's current owner.
    /// @param to The would-be recipient.
    /// @param tokenId The token that was asked to move.
    error TransferForbidden(address from, address to, uint256 tokenId);

    /// @notice Approvals are disabled, so marketplaces list every token as
    /// locked; `approve` and `setApprovalForAll` always revert.
    error ApprovalForbidden();

    /// @notice The UTC day in progress has reached its mint cap, or the cap
    /// is 0 and minting is paused: no token can be minted until the next UTC
    /// day begins or the admin raises the cap.
    /// @param cap The daily cap in force.
    error DailyCapExceeded(uint256 cap);

    /// @notice Deploys the contract with `admin` managing roles and `minter`
    /// allowed to mint.
    /// @param admin The address that receives `DEFAULT_ADMIN_ROLE`.
    /// @param minter The address that receives `MINTER_ROLE`: the relayer.
    constructor(address admin, address minter) ERC721("Proof of Visit", "POV") {
        if (admin == address(0)) revert ZeroAdmin();
        if (minter == address(0)) revert ZeroMinter();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
    }

    /// @notice Mints `to` its token: one per wallet per chain, within the
    /// day's mint cap, no supply limit.
    /// @dev Restricted to `MINTER_ROLE`. The recipient is checked before
    /// the day's cap, so a duplicate claim reports its own wallet whatever
    /// the day holds, and the day's counter only moves on a mint that
    /// happens. Uses `_mint`, never `_safeMint`, so the recipient is not
    /// called back: smart wallets without an `IERC721Receiver` implementation
    /// can claim.
    /// @param to The visitor's wallet.
    /// @return tokenId The minted token id, sequential from 1.
    // The UTC-day rollover is chain time by design, not elapsed-time logic
    // a validator could game: the minutes of drift a validator can add
    // cannot move a per-day cap. Accepted for the whole function because
    // Slither reports the finding against `mint` itself.
    // slither-disable-next-line timestamp -- the UTC-day rollover is chain time on purpose; validator drift cannot move a per-day cap
    function mint(address to) external onlyRole(MINTER_ROLE) returns (uint256 tokenId) {
        if (to == address(0)) revert ZeroMintRecipient();
        if (balanceOf(to) != 0) revert AlreadyClaimed(to);
        // The counter resets lazily on the first mint of a new UTC day: a
        // day with no mint leaves the old counter in storage, and
        // `mintsToday` answers for it.
        uint256 day = block.timestamp / 1 days;
        // The UTC day is measured on chain time on purpose; a validator's
        // minutes of timestamp drift around midnight cannot move a
        // 100-mints-per-day cap enough to matter.
        // forge-lint: disable-next-line(block-timestamp)
        if (day != _currentDay) {
            _currentDay = day;
            _dayMinted = 0;
        }
        if (_dayMinted >= _dailyCap) revert DailyCapExceeded(_dailyCap);
        _dayMinted += 1;
        tokenId = ++_totalMinted;
        // The recipient is deliberately not called back (see the NatSpec
        // above); `_safeMint` would let a hostile contract revert the mint.
        // forge-lint: disable-next-line(unsafe-oz-erc721-mint)
        _mint(to, tokenId);
        emit Locked(tokenId);
    }

    /// @notice The number of tokens ever minted.
    /// @return The total, which is also the highest minted token id.
    function totalMinted() external view returns (uint256) {
        return _totalMinted;
    }

    /// @notice The maximum mints per UTC day, set by the admin. 0 pauses
    /// minting.
    /// @return The daily cap in force.
    function dailyCap() external view returns (uint256) {
        return _dailyCap;
    }

    /// @notice The mints of the UTC day in progress on the chain, the count
    /// the cap is enforced against.
    /// @return The day's minted count; a day no token was minted in reads 0.
    // Reads the same chain-time day `mint` counts on, so the answer matches
    // the rule the cap is enforced with; the same chain-time acceptance as
    // in `mint` applies, and the strict day-number match is the predicate
    // itself (is it the UTC day the counter belongs to), not elapsed-time
    // logic. Slither reports both findings against `mintsToday` itself.
    // slither-disable-next-line incorrect-equality,timestamp -- the strict day-number match is the predicate itself; chain-time drift is accepted as in mint
    function mintsToday() external view returns (uint256) {
        // forge-lint: disable-next-line(block-timestamp)
        return block.timestamp / 1 days == _currentDay ? _dayMinted : 0;
    }

    /// @notice Every token is locked forever: `true` for any minted token.
    /// @dev Reverts for a token that does not exist, as ERC-5192 requires.
    /// @param tokenId The token to query.
    /// @return Always `true` for a token that exists.
    function locked(uint256 tokenId) external view returns (bool) {
        _requireOwned(tokenId);
        return true;
    }

    /// @notice The metadata URI, shared by every token and set by the admin.
    /// @param tokenId Any minted token; the answer is the same for all of
    /// them.
    /// @return The metadata URI, "" until the admin sets one.
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return _tokenURI;
    }

    /// @notice Sets the metadata URI shared by every token.
    /// @dev Emits `TokenURIUpdated` and the ERC-4906 `BatchMetadataUpdate`
    /// spanning every possible id, so marketplaces refresh their cache.
    /// @param uri The new metadata URI.
    function setTokenURI(string calldata uri) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _tokenURI = uri;
        emit TokenURIUpdated(uri);
        emit BatchMetadataUpdate(0, type(uint256).max);
    }

    /// @notice The collection-level URI marketplaces ask for (ERC-7572).
    /// @return The collection URI, "" until the admin sets one.
    function contractURI() external view returns (string memory) {
        return _contractURI;
    }

    /// @notice Sets the collection-level URI marketplaces ask for.
    /// @dev Emits the argument-less ERC-7572 `ContractURIUpdated` event.
    /// @param uri The new collection URI.
    function setContractURI(string calldata uri) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _contractURI = uri;
        emit ContractURIUpdated();
    }

    /// @notice Sets the maximum mints per UTC day.
    /// @dev Restricted to the admin. 0 pauses minting and doubles as the
    /// emergency brake; a cap below the mints already made today holds until
    /// the next UTC day begins, and a higher cap applies immediately.
    /// @param cap The new daily cap.
    function setDailyCap(uint256 cap) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _dailyCap = cap;
        emit DailyCapUpdated(cap);
    }

    /// @notice Reports every interface the contract implements: ERC-721,
    /// ERC-721 Metadata, ERC-5192, ERC-4906, AccessControl and ERC-165.
    /// @param interfaceId The interface id to check.
    /// @return Whether the contract implements the interface.
    function supportsInterface(bytes4 interfaceId) public view override(ERC721, AccessControl, IERC165) returns (bool) {
        return interfaceId == type(IERC5192).interfaceId || interfaceId == ERC4906_INTERFACE_ID
            || super.supportsInterface(interfaceId);
    }

    /// @notice Approvals are disabled so marketplaces show every token as
    /// locked (ERC-5192); this always reverts.
    function approve(address, uint256) public pure override(ERC721, IERC721) {
        revert ApprovalForbidden();
    }

    /// @notice Approvals are disabled so marketplaces show every token as
    /// locked (ERC-5192); this always reverts.
    function setApprovalForAll(address, bool) public pure override(ERC721, IERC721) {
        revert ApprovalForbidden();
    }

    /// @dev The only ownership change this contract allows is a mint: a token
    /// that already exists can never move, in either direction (transfer or
    /// burn). The zero address never reaches `_update` either, because
    /// `_mint` and every external ERC-721 entry reject it first.
    /// @param to The mint's recipient; never the zero address, which
    /// `_mint` rejects before `_update` runs.
    /// @param tokenId The token being updated.
    /// @param auth The caller to authorize, zero while minting.
    /// @return The token's previous owner: always zero, because any update
    /// of an existing token reverts.
    function _update(address to, uint256 tokenId, address auth) internal virtual override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0)) revert TransferForbidden(from, to, tokenId);
        return super._update(to, tokenId, auth);
    }
}
