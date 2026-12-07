// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title ERC-5192: Minimal Soulbound NFTs.
/// @notice The interface as specified by https://eips.ethereum.org/EIPS/eip-5192.
/// The interface ID is 0xb45a3c0e.
interface IERC5192 {
    /// @notice Emitted when the locking status is changed to locked.
    /// @dev If a token is minted and the status is locked, this event should
    /// be emitted.
    /// @param tokenId The identifier for a token.
    event Locked(uint256 tokenId);

    /// @notice Emitted when the locking status is changed to unlocked.
    /// @dev If a token is minted and the status is unlocked, this event should
    /// be emitted. ProofOfVisit is always locked, so it never emits this.
    /// @param tokenId The identifier for a token.
    event Unlocked(uint256 tokenId);

    /// @notice Returns the locking status of a soulbound token.
    /// @dev SBTs assigned to zero address are considered invalid, and queries
    /// about them do throw.
    /// @param tokenId The identifier for an SBT.
    /// @return Whether the token is locked.
    function locked(uint256 tokenId) external view returns (bool);
}
