// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {IERC4906} from "@openzeppelin/contracts/interfaces/IERC4906.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @notice Fuzz tests for every external function of ProofOfVisit, written
/// from issue #37: bounded random inputs (addresses, token ids, roles,
/// callers), including calls from accounts that hold no role. Each test is an
/// oracle: it derives the exact outcome (return value, revert, event, state)
/// from the specification and the observed pre-call state, so a run that
/// leaves the contract in a different state than asserted fails, whatever the
/// inputs were.
/// @dev Foundry reverts to the post-setUp snapshot between fuzz runs, but the
/// oracles read the observed pre-call state (`totalMinted`, `balanceOf`)
/// instead of assuming anything about it, so they stay exact whatever the
/// fuzzer's state policy is. The fuzz seed is not pinned: these tests are
/// excluded from `.gas-snapshot`, whose numbers a random seed would move.
contract ProofOfVisitFuzzTest is Test {
    address private admin;
    address private minter;
    ProofOfVisit private pov;
    // Cached because `pov.MINTER_ROLE()` and `pov.DEFAULT_ADMIN_ROLE()` are
    // external calls that would otherwise consume a registered `vm.prank`,
    // `vm.expectEmit` or `vm.expectRevert` waiting for the call under test.
    bytes32 private adminRole;
    bytes32 private minterRole;
    /// @dev The address every read-back helper can mint to; it holds at most
    /// one token, so the id it holds is found in a short walk over the
    /// minted ids.
    address private reader;

    function setUp() public {
        admin = makeAddr("admin");
        minter = makeAddr("minter");
        reader = makeAddr("fuzz-reader");
        pov = new ProofOfVisit(admin, minter);
        // A fresh deployment is paused (cap 0), so the cap is opened the way
        // the admin does on a real chain: the oracles below mint against a
        // contract with no practical limit, and the daily-cap fuzz deploys
        // its own instances to work around the boundary.
        vm.prank(admin);
        pov.setDailyCap(type(uint256).max);
        adminRole = pov.DEFAULT_ADMIN_ROLE();
        minterRole = pov.MINTER_ROLE();
    }

    // ------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------

    function testFuzz_constructorAcceptsAnyPairOfNonZeroAddresses(address adminArg, address minterArg) public {
        vm.assume(adminArg != address(0));
        vm.assume(minterArg != address(0));

        ProofOfVisit fresh = new ProofOfVisit(adminArg, minterArg);

        assertEq(fresh.name(), "Proof of Visit", "the collection name is fixed");
        assertEq(fresh.symbol(), "POV", "the collection symbol is fixed");
        assertTrue(fresh.hasRole(adminRole, adminArg), "the admin holds DEFAULT_ADMIN_ROLE");
        assertTrue(fresh.hasRole(minterRole, minterArg), "the relayer holds MINTER_ROLE");
        // The constructor does not refuse an admin that is also the relayer
        // (the deploy script does, at its own gate), so the two roles simply
        // pile up on that one address.
        bool sameWallet = adminArg == minterArg;
        assertEq(fresh.hasRole(minterRole, adminArg), sameWallet, "the admin mints only if it is the relayer");
        assertEq(fresh.hasRole(adminRole, minterArg), sameWallet, "the relayer manages roles only if it is the admin");
    }

    function testFuzz_constructorRefusesAZeroAdminOrMinter(address adminArg, address minterArg) public {
        if (adminArg == address(0) || minterArg == address(0)) {
            // The admin is checked first, so a zero admin wins even when the
            // minter is zero too.
            vm.expectRevert(adminArg == address(0) ? ProofOfVisit.ZeroAdmin.selector : ProofOfVisit.ZeroMinter.selector);
        }
        new ProofOfVisit(adminArg, minterArg);
    }

    // ------------------------------------------------------------------
    // Minting
    // ------------------------------------------------------------------

    function testFuzz_mintByAnyAccount(address caller, address to) public {
        uint256 totalBefore = pov.totalMinted();

        if (!pov.hasRole(minterRole, caller)) {
            vm.prank(caller);
            vm.expectRevert(
                abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, caller, minterRole)
            );
            pov.mint(to);
            assertEq(pov.totalMinted(), totalBefore, "a mint without the role mints nothing");
        } else if (to == address(0)) {
            vm.prank(caller);
            vm.expectRevert(ProofOfVisit.ZeroMintRecipient.selector);
            pov.mint(to);
            assertEq(pov.totalMinted(), totalBefore, "a mint to nobody mints nothing");
        } else if (pov.balanceOf(to) != 0) {
            vm.prank(caller);
            vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.AlreadyClaimed.selector, to));
            pov.mint(to);
            assertEq(pov.totalMinted(), totalBefore, "a second mint to a wallet mints nothing");
        } else {
            vm.prank(caller);
            uint256 tokenId = pov.mint(to);

            assertEq(tokenId, totalBefore + 1, "ids are sequential from totalMinted");
            assertEq(pov.ownerOf(tokenId), to, "minting sets the owner");
            assertEq(pov.balanceOf(to), 1, "a wallet holds exactly one token");
            assertTrue(pov.locked(tokenId), "a minted token is locked");
            assertEq(pov.totalMinted(), totalBefore + 1, "totalMinted counts the mint");
        }
    }

    function testFuzz_anAccountGivenTheMinterRoleMintsTheNextId(address newRelayer, address to) public {
        vm.assume(newRelayer != address(0));
        vm.assume(newRelayer != admin);
        vm.assume(newRelayer != minter);

        vm.prank(admin);
        pov.grantRole(minterRole, newRelayer);
        assertTrue(pov.hasRole(minterRole, newRelayer), "grantRole gives the role");

        uint256 totalBefore = pov.totalMinted();
        if (to == address(0)) {
            vm.prank(newRelayer);
            vm.expectRevert(ProofOfVisit.ZeroMintRecipient.selector);
            pov.mint(to);
            assertEq(pov.totalMinted(), totalBefore, "a mint to nobody mints nothing");
        } else if (pov.balanceOf(to) != 0) {
            vm.prank(newRelayer);
            vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.AlreadyClaimed.selector, to));
            pov.mint(to);
            assertEq(pov.totalMinted(), totalBefore, "a second mint to a wallet mints nothing");
        } else {
            vm.prank(newRelayer);
            uint256 tokenId = pov.mint(to);
            assertEq(tokenId, totalBefore + 1, "the new relayer mints the next id");
            assertEq(pov.totalMinted(), totalBefore + 1, "totalMinted counts the mint");
        }
    }

    function testFuzz_aRelayerLosingTheRoleNeverMintsAgain(address to) public {
        vm.prank(admin);
        pov.revokeRole(minterRole, minter);
        assertFalse(pov.hasRole(minterRole, minter), "revokeRole takes the role");

        vm.prank(minter);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, minter, minterRole)
        );
        pov.mint(to);
    }

    // ------------------------------------------------------------------
    // Daily cap
    // ------------------------------------------------------------------

    function testFuzz_setDailyCapIsOnlyForTheAdmin(address caller, uint256 cap) public {
        uint256 capBefore = pov.dailyCap();

        if (caller == admin) {
            vm.expectEmit(true, true, true, true, address(pov));
            emit ProofOfVisit.DailyCapUpdated(cap);
            vm.prank(admin);
            pov.setDailyCap(cap);

            assertEq(pov.dailyCap(), cap, "the cap reads back");
        } else {
            vm.prank(caller);
            vm.expectRevert(
                abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, caller, adminRole)
            );
            pov.setDailyCap(cap);

            assertEq(pov.dailyCap(), capBefore, "a refused change sets nothing");
        }
    }

    function testFuzz_mintStopsAtTheDaysCap(uint8 mintsSeed, uint256 capSeed) public {
        // A fresh contract, so the day's count and the cap are exactly
        // known; the cap is bounded so the fuzzer works on both sides of the
        // boundary.
        ProofOfVisit fresh = new ProofOfVisit(admin, minter);
        uint256 cap = bound(capSeed, 1, 8);
        vm.prank(admin);
        fresh.setDailyCap(cap);

        uint256 minted = mintsSeed % (cap + 1);
        for (uint256 i = 0; i < minted; i++) {
            // The wallet is computed before the prank: `makeAddr` is a
            // cheatcode call that would otherwise consume it.
            address wallet = makeAddr(string.concat("cap-fuzz-", vm.toString(i)));
            vm.prank(minter);
            fresh.mint(wallet);
        }
        assertEq(fresh.mintsToday(), minted, "the day counts exactly the mints made");

        address visitor = makeAddr("cap-fuzz-next");
        if (minted < cap) {
            vm.prank(minter);
            uint256 tokenId = fresh.mint(visitor);

            assertEq(tokenId, minted + 1, "a mint below the cap succeeds");
            assertEq(fresh.mintsToday(), minted + 1, "the successful mint counts");
        } else {
            vm.prank(minter);
            vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.DailyCapExceeded.selector, cap));
            fresh.mint(visitor);

            assertEq(fresh.totalMinted(), minted, "the refused mint mints nothing");
            assertEq(fresh.mintsToday(), minted, "the refused mint does not count");
        }
    }

    function testFuzz_theDayCounterResetsAtEachUtcDayBoundary(uint8 mintsSeed, uint256 jumpSeed) public {
        ProofOfVisit fresh = new ProofOfVisit(admin, minter);
        vm.prank(admin);
        fresh.setDailyCap(1);

        uint256 minted = mintsSeed % 2;
        if (minted == 1) {
            address wallet = makeAddr("day-fuzz-first");
            vm.prank(minter);
            fresh.mint(wallet);
        }

        // Forward only: a chain's time never runs backwards. Up to two
        // days, so the jump both stays inside a day and crosses midnights.
        // The timestamp is captured first: reading `block.timestamp` across
        // the `vm.warp` that changes it is what the lint warns about.
        uint256 start = vm.getBlockTimestamp();
        uint256 dayBefore = start / 1 days;
        vm.warp(start + bound(jumpSeed, 1, 2 days));
        bool crossedIntoANewDay = block.timestamp / 1 days != dayBefore;

        assertEq(
            fresh.mintsToday(), crossedIntoANewDay ? 0 : minted, "the day's count resets exactly at a UTC boundary"
        );

        // The cap is enforced against the count of whichever day the chain
        // is in now.
        address visitor = makeAddr("day-fuzz-next");
        if (crossedIntoANewDay || minted == 0) {
            vm.prank(minter);
            uint256 tokenId = fresh.mint(visitor);
            assertEq(fresh.mintsToday(), 1, "the new day counts its own mints");
            assertTrue(tokenId > 0, "the id is sequential");
        } else {
            vm.prank(minter);
            vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.DailyCapExceeded.selector, 1));
            fresh.mint(visitor);
        }
    }

    // ------------------------------------------------------------------
    // Soulbound state: `locked`, `ownerOf`, `tokenURI`
    // ------------------------------------------------------------------

    function testFuzz_lockedIsTrueForAMintedTokenAndOnlyForThat(uint8 extraMints, uint256 rawId) public {
        uint256 total = _mintToFreshWallets(extraMints % 5);

        uint256 tokenId = bound(rawId, 0, total + 2);
        if (tokenId >= 1 && tokenId <= total) {
            assertTrue(pov.locked(tokenId), "every minted token is locked");
        } else {
            vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, tokenId));
            pov.locked(tokenId);
        }
    }

    function testFuzz_ownerOfNamesTheMinterForAMintedTokenAndRevertsPastIt(uint8 extraMints, uint256 rawId) public {
        address holder = makeAddr("owner-holder");
        vm.prank(minter);
        uint256 heldId = pov.mint(holder);
        // The returned total already counts the holder's token, so the ids
        // are exactly 1..total.
        uint256 total = _mintToFreshWallets(extraMints % 5);

        uint256 tokenId = bound(rawId, 0, total + 2);
        if (tokenId == heldId) {
            assertEq(pov.ownerOf(tokenId), holder, "the owner of a minted token never changes");
        } else if (tokenId >= 1 && tokenId <= total) {
            assertTrue(pov.ownerOf(tokenId) != address(0), "every minted id has an owner");
        } else {
            vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, tokenId));
            pov.ownerOf(tokenId);
        }
    }

    function testFuzz_tokenURIAnswersForAMintedTokenAndRevertsPastIt(uint8 extraMints, uint256 rawId) public {
        uint256 total = _mintToFreshWallets(extraMints % 5);

        uint256 tokenId = bound(rawId, 0, total + 2);
        if (tokenId >= 1 && tokenId <= total) {
            assertEq(pov.tokenURI(tokenId), "", "the URI is empty until the admin sets one");
        } else {
            vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, tokenId));
            pov.tokenURI(tokenId);
        }
    }

    // ------------------------------------------------------------------
    // Soulbound rules: transfers and approvals always revert
    // ------------------------------------------------------------------

    // A real `msg.sender` is never the zero address; only `vm.prank` can
    // make one, and OpenZeppelin's `_update` then skips its authorization
    // check entirely (an `auth` of zero is a mint, not a transfer), so the
    // revert differs. The transfer fuzz below assumes a non-zero caller.

    function testFuzz_transferFromAlwaysRevertsForAnyone(address caller, address from, address to, uint256 rawId)
        public
    {
        vm.assume(caller != address(0));
        address holder = makeAddr("transfer-holder");
        vm.prank(minter);
        pov.mint(holder);

        uint256 tokenId = bound(rawId, 0, 4);
        vm.prank(caller);
        if (to == address(0)) {
            // The zero receiver is rejected before the token is looked up.
            vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(0)));
        } else if (tokenId == 1) {
            vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.TransferForbidden.selector, holder, to, tokenId));
        } else {
            vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, tokenId));
        }
        pov.transferFrom(from, to, tokenId);

        assertEq(pov.ownerOf(1), holder, "a refused transfer never moves the token");
    }

    function testFuzz_safeTransferFromAlwaysRevertsForAnyone(address caller, address from, address to, uint256 rawId)
        public
    {
        vm.assume(caller != address(0));
        address holder = makeAddr("safe-holder");
        vm.prank(minter);
        pov.mint(holder);

        uint256 tokenId = bound(rawId, 0, 4);
        vm.prank(caller);
        if (to == address(0)) {
            vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(0)));
        } else if (tokenId == 1) {
            vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.TransferForbidden.selector, holder, to, tokenId));
        } else {
            vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, tokenId));
        }
        pov.safeTransferFrom(from, to, tokenId);
    }

    function testFuzz_safeTransferFromWithDataAlwaysRevertsForAnyone(
        address caller,
        address from,
        address to,
        uint256 rawId,
        bytes memory data
    ) public {
        vm.assume(caller != address(0));
        address holder = makeAddr("safe-data-holder");
        vm.prank(minter);
        pov.mint(holder);

        uint256 tokenId = bound(rawId, 0, 4);
        vm.prank(caller);
        if (to == address(0)) {
            vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(0)));
        } else if (tokenId == 1) {
            vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.TransferForbidden.selector, holder, to, tokenId));
        } else {
            vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, tokenId));
        }
        pov.safeTransferFrom(from, to, tokenId, data);
    }

    function testFuzz_approveAlwaysRevertsForAnyone(address caller, address operator, uint256 rawId) public {
        address holder = makeAddr("approve-holder");
        vm.prank(minter);
        uint256 tokenId = pov.mint(holder);

        // The id under approval is random, existing or not: the answer never
        // changes.
        uint256 anyId = bound(rawId, 0, tokenId + 3);
        vm.prank(caller);
        vm.expectRevert(ProofOfVisit.ApprovalForbidden.selector);
        pov.approve(operator, anyId);

        assertEq(pov.getApproved(tokenId), address(0), "no approval can ever exist");
    }

    function testFuzz_setApprovalForAllAlwaysRevertsForAnyone(address caller, address operator, bool approved) public {
        vm.prank(caller);
        vm.expectRevert(ProofOfVisit.ApprovalForbidden.selector);
        pov.setApprovalForAll(operator, approved);

        assertFalse(pov.isApprovedForAll(caller, operator), "no operator approval can ever exist");
    }

    // ------------------------------------------------------------------
    // Roles
    // ------------------------------------------------------------------

    function testFuzz_grantRoleIsOnlyForTheAdmin(address caller, bytes32 role, address account) public {
        bool heldBefore = pov.hasRole(role, account);

        if (caller == admin) {
            if (!heldBefore) {
                vm.expectEmit(true, true, true, true, address(pov));
                emit IAccessControl.RoleGranted(role, account, admin);
            }
            vm.prank(admin);
            pov.grantRole(role, account);
            assertTrue(pov.hasRole(role, account), "grantRole gives the role");

            if (role == minterRole) {
                // The role is real: its holder mints the next id. The wallet
                // and the total are read before the prank so no external call
                // sits between `vm.prank` and the mint.
                uint256 totalBefore = pov.totalMinted();
                address fresh = makeAddr(string.concat("granted-mint-", vm.toString(totalBefore)));
                vm.prank(account);
                uint256 mintedId = pov.mint(fresh);
                assertEq(mintedId, totalBefore + 1, "the granted account mints the next id");
            }
        } else {
            vm.prank(caller);
            vm.expectRevert(
                abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, caller, adminRole)
            );
            pov.grantRole(role, account);
            assertEq(pov.hasRole(role, account), heldBefore, "a refused grant changes nothing");
        }
    }

    function testFuzz_revokeRoleIsOnlyForTheAdmin(address caller, bytes32 role, address account) public {
        bool heldBefore = pov.hasRole(role, account);

        if (caller == admin) {
            if (heldBefore) {
                vm.expectEmit(true, true, true, true, address(pov));
                emit IAccessControl.RoleRevoked(role, account, admin);
            }
            vm.prank(admin);
            pov.revokeRole(role, account);
            assertFalse(pov.hasRole(role, account), "revokeRole takes the role");
        } else {
            vm.prank(caller);
            vm.expectRevert(
                abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, caller, adminRole)
            );
            pov.revokeRole(role, account);
            assertEq(pov.hasRole(role, account), heldBefore, "a refused revoke changes nothing");
        }
    }

    function testFuzz_renounceRoleIsOnlyForOnesOwnAccount(address caller, bytes32 role, address account) public {
        bool heldBefore = pov.hasRole(role, account);

        if (caller == account) {
            if (heldBefore) {
                vm.expectEmit(true, true, true, true, address(pov));
                emit IAccessControl.RoleRevoked(role, account, account);
            }
            vm.prank(caller);
            pov.renounceRole(role, account);
            assertFalse(pov.hasRole(role, account), "renouncing drops the role");
        } else {
            vm.prank(caller);
            vm.expectRevert(IAccessControl.AccessControlBadConfirmation.selector);
            pov.renounceRole(role, account);
            assertEq(pov.hasRole(role, account), heldBefore, "a refused renunciation changes nothing");
        }
    }

    function testFuzz_hasRoleAnswersExactlyTheGrantedRoles(bytes32 role, address account) public view {
        bool expected = (role == adminRole && account == admin) || (role == minterRole && account == minter);
        assertEq(pov.hasRole(role, account), expected, "only the deployed roles are held");
    }

    function testFuzz_getRoleAdminIsTheAdminRoleForAnyRole(bytes32 role) public view {
        assertEq(pov.getRoleAdmin(role), adminRole, "every role is administered by the admin role");
    }

    // ------------------------------------------------------------------
    // Metadata
    // ------------------------------------------------------------------

    function testFuzz_setTokenURIIsOnlyForTheAdmin(address caller, string calldata uri) public {
        if (caller == admin) {
            vm.expectEmit(true, true, true, true, address(pov));
            emit ProofOfVisit.TokenURIUpdated(uri);
            vm.expectEmit(true, true, true, true, address(pov));
            // The refresh spans every id, so marketplaces drop their cache of
            // tokens minted before the change.
            emit IERC4906.BatchMetadataUpdate(0, type(uint256).max);
            vm.prank(admin);
            pov.setTokenURI(uri);

            assertEq(pov.tokenURI(_tokenHeldByReader()), uri, "every token answers with the new URI");
        } else {
            vm.prank(caller);
            vm.expectRevert(
                abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, caller, adminRole)
            );
            pov.setTokenURI(uri);
        }
    }

    function testFuzz_setContractURIIsOnlyForTheAdmin(address caller, string calldata uri) public {
        if (caller == admin) {
            vm.expectEmit(true, true, true, true, address(pov));
            // ERC-7572's event carries no arguments; marketplaces re-read
            // `contractURI()` when they see it.
            emit ProofOfVisit.ContractURIUpdated();
            vm.prank(admin);
            pov.setContractURI(uri);

            assertEq(pov.contractURI(), uri, "the new collection URI is readable");
        } else {
            vm.prank(caller);
            vm.expectRevert(
                abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, caller, adminRole)
            );
            pov.setContractURI(uri);
            assertEq(pov.contractURI(), "", "a refused change sets nothing");
        }
    }

    // ------------------------------------------------------------------
    // Interfaces
    // ------------------------------------------------------------------

    function testFuzz_supportsInterfaceAnswersExactlyTheImplementedSet(bytes4 interfaceId) public view {
        bool expected = interfaceId == type(IERC721).interfaceId || interfaceId == 0x5b5e139f // ERC-721 Metadata
            || interfaceId == type(IAccessControl).interfaceId || interfaceId == 0x01ffc9a7 // ERC-165
            || interfaceId == 0xb45a3c0e // ERC-5192, as fixed by that EIP
            || interfaceId == 0x49064906; // ERC-4906, as fixed by that EIP
        assertEq(pov.supportsInterface(interfaceId), expected, "exactly the implemented interfaces answer true");
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /// @dev Mints `count` tokens to as many fresh wallets and returns the
    /// total minted after it. The ids are then exactly 1..total. Each wallet
    /// is computed before the prank: a cheatcode call such as `makeAddr`
    /// between `vm.prank` and the mint would consume the prank.
    function _mintToFreshWallets(uint256 count) internal returns (uint256) {
        for (uint256 i = 0; i < count; i++) {
            address wallet = makeAddr(string.concat("fuzz-visitor-", vm.toString(pov.totalMinted())));
            vm.prank(minter);
            pov.mint(wallet);
        }
        return pov.totalMinted();
    }

    /// @dev A minted id the `reader` wallet holds, minting one first when it
    /// holds none yet, so a URI read-back always has a token to read.
    function _tokenHeldByReader() internal returns (uint256) {
        if (pov.balanceOf(reader) == 0) {
            vm.prank(minter);
            return pov.mint(reader);
        }
        // Every holder has exactly one token, and the minted count in a fuzz
        // run stays small, so the walk is short. Reached only if a future
        // Foundry changes its between-runs state policy.
        for (uint256 tokenId = 1; tokenId <= pov.totalMinted(); tokenId++) {
            if (pov.ownerOf(tokenId) == reader) return tokenId;
        }
        revert("the reader holds a token that cannot be found");
    }
}
