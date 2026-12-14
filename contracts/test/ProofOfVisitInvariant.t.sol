// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @title ProofOfVisitHandler
/// @notice The bounded actor that drives the contract while the invariant
/// fuzzer runs: it mints, tries transfers and approvals, grants, revokes
/// and renounces roles, sets the daily cap and advances the chain's time,
/// from random actors of a small pool. Everything it
/// observes it also records in ghost variables, so the invariants can tell
/// the state the contract reached from the state its rules allow.
/// @dev Every call to the contract is wrapped in a `vm.prank` from an actor
/// of the pool and a `try`/`catch`, so an expected revert (an unauthorized
/// caller, a zero recipient, a wallet that already claimed) is explored
/// rather than reported as a failure. The ghosts record what happened at
/// the time it happened, because later calls may change the roles the actor
/// held. Nothing here asserts: the invariants do.
contract ProofOfVisitHandler is Test {
    ProofOfVisit private pov;
    address[] private actors;
    bytes32 private adminRole;
    bytes32 private minterRole;
    /// @dev A third role nobody holds, so the fuzzer also grants and
    /// revokes roles the contract does not know about.
    bytes32 private unknownRole = keccak256("unknown-role");

    // --- ghost variables: what the handler saw happen, when it happened ---

    /// @notice Successful mints, by any handler call.
    uint256 public ghostTotalMinted;
    /// @notice Successful mints whose caller held `MINTER_ROLE` at the time
    /// of the mint, checked before the call was made.
    uint256 public ghostVerifiedMints;
    /// @notice Per-actor token count, the mirror of `balanceOf`.
    mapping(address => uint256) public ghostBalanceOf;
    /// @notice The owner each token id was minted to.
    mapping(uint256 => address) public ghostOwnerAtMint;
    /// @notice Transfers and approvals that succeeded (none may ever).
    uint256 public ghostTransfersSucceeded;
    uint256 public ghostApprovalsSucceeded;
    /// @notice Role changes and URI changes made by a caller that did not
    /// hold `DEFAULT_ADMIN_ROLE` at the time (none may ever).
    uint256 public ghostRoleChangesWithoutAdmin;
    uint256 public ghostUriChangesWithoutAdmin;
    /// @notice The mirrors of the two roles the pool can hold.
    mapping(address => bool) public ghostAdminRole;
    mapping(address => bool) public ghostMinterRole;
    /// @notice The URIs the handler saw set, the mirrors of `tokenURI` and
    /// `contractURI`.
    string public ghostTokenUri;
    string public ghostContractUri;
    /// @notice The daily cap the handler saw set, the mirror of `dailyCap`.
    uint256 public ghostDailyCap;
    /// @notice The UTC day (`block.timestamp / 1 days`) the ghost count
    /// below belongs to; reset lazily, exactly the way the contract resets
    /// its own counter, on the first mint of a new day.
    uint256 public ghostCurrentDay;
    /// @notice Successful mints of `ghostCurrentDay`, the mirror the
    /// contract's `mintsToday` must answer with.
    uint256 public ghostDayMinted;
    /// @notice Successful mints made past the day's cap (none may ever).
    uint256 public ghostCapViolations;
    /// @notice Daily-cap changes made by a caller that did not hold
    /// `DEFAULT_ADMIN_ROLE` at the time (none may ever).
    uint256 public ghostCapChangesWithoutAdmin;

    /// @param _pov The contract under test.
    /// @param _admin The deployment's admin.
    /// @param _minter The deployment's relayer.
    constructor(ProofOfVisit _pov, address _admin, address _minter) {
        pov = _pov;
        adminRole = pov.DEFAULT_ADMIN_ROLE();
        minterRole = pov.MINTER_ROLE();
        actors.push(_admin);
        actors.push(_minter);
        actors.push(address(this)); // a contract wallet: minting never calls it back
        for (uint256 i = 0; i < 12; i++) {
            actors.push(makeAddr(string.concat("inv-visitor-", vm.toString(i))));
        }
        actors.push(makeAddr("inv-attacker-0"));
        actors.push(makeAddr("inv-attacker-1"));
        ghostAdminRole[_admin] = true;
        ghostMinterRole[_minter] = true;
        // The mirror starts from the observed state: the deployment's cap
        // was set before the handler was built.
        ghostDailyCap = pov.dailyCap();
    }

    // ------------------------------------------------------------------
    // The actor pool
    // ------------------------------------------------------------------

    /// @notice The number of actors the handler draws from.
    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    /// @notice The actor at `index`, so the invariants can walk the whole
    /// world the handler can touch.
    function actor(uint256 index) external view returns (address) {
        return actors[index];
    }

    /// @notice Whether `account` is one of the actors the handler draws
    /// from: every owner, caller and recipient is one.
    function isActor(address account) external view returns (bool) {
        for (uint256 i = 0; i < actors.length; i++) {
            if (actors[i] == account) return true;
        }
        return false;
    }

    function _anyone(uint256 seed) internal view returns (address) {
        return actors[seed % actors.length];
    }

    /// @dev One of the accounts that hold `MINTER_ROLE` right now, drawn
    /// by `seed`; any actor when nobody holds the role (it was renounced).
    /// Read from the contract, not the ghost mirror, so the bias follows
    /// the roles the fuzzer actually granted and revoked.
    function _minterHolder(uint256 seed) internal view returns (address) {
        uint256 holders;
        for (uint256 i = 0; i < actors.length; i++) {
            if (pov.hasRole(minterRole, actors[i])) holders++;
        }
        if (holders == 0) return _anyone(seed);
        uint256 pick = seed % holders;
        uint256 seen;
        for (uint256 i = 0; i < actors.length; i++) {
            if (!pov.hasRole(minterRole, actors[i])) continue;
            if (seen == pick) return actors[i];
            seen++;
        }
        return _anyone(seed); // unreachable: pick < holders
    }

    /// @dev One of the two mirrored roles, or the unknown one.
    function _role(uint256 seed) internal view returns (bytes32) {
        if (seed % 3 == 0) return minterRole;
        if (seed % 3 == 1) return adminRole;
        return unknownRole;
    }

    // ------------------------------------------------------------------
    // Minting
    // ------------------------------------------------------------------

    function mint(uint256 callerSeed, uint256 toSeed) external {
        // Three mints in four come from an account that holds MINTER_ROLE
        // right now, so a run mints many tokens and the multi-token
        // invariants have real depth; the fourth still tries any caller,
        // which keeps the unauthorized-mint path explored.
        address caller = (callerSeed % 4 == 0) ? _anyone(callerSeed) : _minterHolder(callerSeed);
        // The zero recipient is worth trying now and then; it can never
        // claim, and the ghosts only count mints that did happen.
        address to = (toSeed % 11 == 0) ? address(0) : _anyone(toSeed);
        // Checked before the call: a later grant or revoke would change the
        // answer, and "held the role at the time" is what the rule says.
        bool heldRole = pov.hasRole(minterRole, caller);
        // The day's count mirrors the contract's: reset lazily, on the
        // first mint of a new UTC day, so the invariants compare like with
        // like whatever timestamp a run ends on.
        uint256 day = block.timestamp / 1 days;
        if (day != ghostCurrentDay) {
            ghostCurrentDay = day;
            ghostDayMinted = 0;
        }

        vm.startPrank(caller);
        try pov.mint(to) returns (uint256 tokenId) {
            // The cap is read as it was at the mint: a later `setDailyCap`
            // cannot turn a past mint into a violation.
            ghostDayMinted++;
            if (ghostDayMinted > ghostDailyCap) ghostCapViolations++;
            ghostTotalMinted++;
            if (heldRole) ghostVerifiedMints++;
            ghostBalanceOf[to]++;
            ghostOwnerAtMint[tokenId] = to;
        } catch {}
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // Transfers and approvals
    // ------------------------------------------------------------------

    function attemptTransfer(uint256 callerSeed, uint256 fromSeed, uint256 toSeed, uint256 idSeed) external {
        address caller = _anyone(callerSeed);
        address from = _anyone(fromSeed);
        address to = (toSeed % 11 == 0) ? address(0) : _anyone(toSeed);
        // Up to and one past the highest minted id, so the boundary is hit.
        uint256 tokenId = idSeed % (ghostTotalMinted + 2);

        // When the drawn id is a token that exists, make it the real owner
        // the transfer is drawn from, and let the owner be the caller half
        // the time: an owner-initiated transfer of an existing token is the
        // one shape the soulbound guard in `_update` exists to stop, so it
        // must dominate what the invariant sees instead of being a
        // 1-in-289 coincidence. The other half keeps the drawn caller,
        // which also explores the operator and wrong-caller paths.
        if (tokenId != 0 && tokenId <= ghostTotalMinted) {
            from = pov.ownerOf(tokenId);
            if (callerSeed % 2 == 0) caller = from;
        }

        vm.startPrank(caller);
        try pov.transferFrom(from, to, tokenId) {
            ghostTransfersSucceeded++;
        } catch {}
        try pov.safeTransferFrom(from, to, tokenId) {
            ghostTransfersSucceeded++;
        } catch {}
        try pov.safeTransferFrom(from, to, tokenId, hex"deadbeef") {
            ghostTransfersSucceeded++;
        } catch {}
        vm.stopPrank();
    }

    function attemptApprovals(uint256 callerSeed, uint256 operatorSeed, uint256 idSeed) external {
        address caller = _anyone(callerSeed);
        address operator = _anyone(operatorSeed);
        uint256 tokenId = idSeed % (ghostTotalMinted + 2);

        vm.startPrank(caller);
        try pov.approve(operator, tokenId) {
            ghostApprovalsSucceeded++;
        } catch {}
        try pov.setApprovalForAll(operator, true) {
            ghostApprovalsSucceeded++;
        } catch {}
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // Roles
    // ------------------------------------------------------------------

    function grantRole(uint256 callerSeed, uint256 accountSeed, uint256 roleSeed) external {
        address caller = _anyone(callerSeed);
        address account = _anyone(accountSeed);
        bytes32 role = _role(roleSeed);
        bool heldAdminRole = pov.hasRole(adminRole, caller);

        vm.startPrank(caller);
        try pov.grantRole(role, account) {
            if (!heldAdminRole) ghostRoleChangesWithoutAdmin++;
            if (role == minterRole) ghostMinterRole[account] = true;
            if (role == adminRole) ghostAdminRole[account] = true;
        } catch {}
        vm.stopPrank();
    }

    function revokeRole(uint256 callerSeed, uint256 accountSeed, uint256 roleSeed) external {
        address caller = _anyone(callerSeed);
        address account = _anyone(accountSeed);
        bytes32 role = _role(roleSeed);
        bool heldAdminRole = pov.hasRole(adminRole, caller);

        vm.startPrank(caller);
        try pov.revokeRole(role, account) {
            if (!heldAdminRole) ghostRoleChangesWithoutAdmin++;
            if (role == minterRole) ghostMinterRole[account] = false;
            if (role == adminRole) ghostAdminRole[account] = false;
        } catch {}
        vm.stopPrank();
    }

    function renounceRole(uint256 callerSeed, uint256 roleSeed) external {
        address caller = _anyone(callerSeed);
        bytes32 role = _role(roleSeed);

        vm.startPrank(caller);
        // Renouncing one's own role is the only accepted shape.
        try pov.renounceRole(role, caller) {
            if (role == minterRole) ghostMinterRole[caller] = false;
            if (role == adminRole) ghostAdminRole[caller] = false;
        } catch {}
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // Metadata
    // ------------------------------------------------------------------

    function setTokenURI(uint256 callerSeed, uint256 uriSeed) external {
        address caller = _anyone(callerSeed);
        // Built before the prank: a cheatcode call such as `vm.toString`
        // would consume it.
        string memory uri = string.concat("ipfs://", vm.toString(uriSeed));
        bool heldAdminRole = pov.hasRole(adminRole, caller);

        vm.startPrank(caller);
        try pov.setTokenURI(uri) {
            if (!heldAdminRole) ghostUriChangesWithoutAdmin++;
            ghostTokenUri = uri;
        } catch {}
        vm.stopPrank();
    }

    function setContractURI(uint256 callerSeed, uint256 uriSeed) external {
        address caller = _anyone(callerSeed);
        string memory uri = string.concat("https://", vm.toString(uriSeed), ".invalid/metadata.json");
        bool heldAdminRole = pov.hasRole(adminRole, caller);

        vm.startPrank(caller);
        try pov.setContractURI(uri) {
            if (!heldAdminRole) ghostUriChangesWithoutAdmin++;
            ghostContractUri = uri;
        } catch {}
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // Daily cap and time
    // ------------------------------------------------------------------

    function setDailyCap(uint256 callerSeed, uint256 capSeed) external {
        address caller = _anyone(callerSeed);
        // Zero pauses minting (the emergency brake); the rest open small
        // caps so the runs work on both sides of the boundary, and now and
        // then a wider one so the multi-token invariants keep their depth.
        uint256 cap = (capSeed % 8 == 0) ? 0 : 1 + (capSeed % 30);
        bool heldAdminRole = pov.hasRole(adminRole, caller);

        vm.startPrank(caller);
        try pov.setDailyCap(cap) {
            if (!heldAdminRole) ghostCapChangesWithoutAdmin++;
            ghostDailyCap = cap;
        } catch {}
        vm.stopPrank();
    }

    function advanceTime(uint256 jumpSeed) external {
        // Forward only: a chain's time never runs backwards. Up to two
        // days, so a run both stays inside a day and crosses UTC midnights,
        // and the lazy day rollover is exercised against real boundaries.
        vm.warp(block.timestamp + (jumpSeed % (2 days + 1)));
    }
}

/// @notice Handler-based invariant tests for ProofOfVisit, written from
/// issue #37. Every invariant names the rule it guards; the handler builds
/// the state, the ghosts remember it, and the invariants prove the contract
/// never left the world its rules describe.
/// @dev The default profile runs a shallow smoke pass; CI runs the
/// `invariant` profile and a local soak can use `ci-deep` (both in
/// `foundry.toml`, both documented in `contracts/README.md`). Each invariant
/// was shown to catch a bug: breaking the rule it guards (a transfer that
/// moves a token, a mint that skips a check, a role change without the
/// admin) makes it fail.
contract ProofOfVisitInvariantTest is Test {
    ProofOfVisit private pov;
    ProofOfVisitHandler private handler;
    bytes32 private adminRole;
    bytes32 private minterRole;

    function setUp() public {
        address admin = makeAddr("inv-admin");
        address minter = makeAddr("inv-minter");
        pov = new ProofOfVisit(admin, minter);
        // A fresh deployment is paused (cap 0); open it the way the admin
        // does on a real chain, so the runs mint for real until the fuzzer
        // moves the cap itself (the handler mirrors the value it finds).
        vm.prank(admin);
        pov.setDailyCap(25);
        handler = new ProofOfVisitHandler(pov, admin, minter);
        adminRole = pov.DEFAULT_ADMIN_ROLE();
        minterRole = pov.MINTER_ROLE();

        // Only the handler drives the contract, and only through the
        // functions below.
        targetContract(address(handler));
        bytes4[] memory selectors = new bytes4[](10);
        selectors[0] = handler.mint.selector;
        selectors[1] = handler.attemptTransfer.selector;
        selectors[2] = handler.attemptApprovals.selector;
        selectors[3] = handler.grantRole.selector;
        selectors[4] = handler.revokeRole.selector;
        selectors[5] = handler.renounceRole.selector;
        selectors[6] = handler.setTokenURI.selector;
        selectors[7] = handler.setContractURI.selector;
        selectors[8] = handler.setDailyCap.selector;
        selectors[9] = handler.advanceTime.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
        excludeContract(address(pov));
    }

    // ------------------------------------------------------------------
    // Invariants
    // ------------------------------------------------------------------

    /// @notice No address holds more than one token.
    function invariant_noAddressHoldsMoreThanOneToken() public view {
        for (uint256 i = 0; i < handler.actorCount(); i++) {
            assertLe(pov.balanceOf(handler.actor(i)), 1, "no address holds more than one token");
        }
    }

    /// @notice The balances of the whole world the handler can mint into sum
    /// to the supply, and each equals its ghost mirror.
    function invariant_theSumOfBalancesIsTheWholeSupply() public view {
        uint256 sum;
        for (uint256 i = 0; i < handler.actorCount(); i++) {
            address actor = handler.actor(i);
            uint256 balance = pov.balanceOf(actor);
            assertEq(balance, handler.ghostBalanceOf(actor), "the balance mirror");
            sum += balance;
        }
        assertEq(sum, pov.totalMinted(), "the balances sum to the minted supply");
    }

    /// @notice Token ids are exactly 1..totalMinted, and no token exists
    /// outside the handler's mints.
    function invariant_tokenIdsAreExactlyOneToTotalMinted() public view {
        uint256 total = pov.totalMinted();
        assertEq(total, handler.ghostTotalMinted(), "only the handler's mints exist");
        for (uint256 id = 1; id <= total; id++) {
            assertTrue(handler.isActor(pov.ownerOf(id)), "every minted id has an owner in the actor pool");
        }
        if (total > 0) {
            try pov.ownerOf(total + 1) {
                assertTrue(false, "an id past the minted supply exists");
            } catch {}
        }
    }

    /// @notice A token's owner never changes after mint.
    function invariant_theOwnerOfATokenNeverChangesAfterMint() public view {
        for (uint256 id = 1; id <= pov.totalMinted(); id++) {
            assertEq(pov.ownerOf(id), handler.ghostOwnerAtMint(id), "a token's owner never changes after mint");
        }
    }

    /// @notice `locked` is true for every minted token.
    function invariant_everyMintedTokenIsLocked() public view {
        for (uint256 id = 1; id <= pov.totalMinted(); id++) {
            assertTrue(pov.locked(id), "every minted token is locked");
        }
    }

    /// @notice Only an account holding `MINTER_ROLE` at the time ever
    /// minted.
    function invariant_onlyAnAccountHoldingTheMinterRoleEverMinted() public view {
        assertEq(
            pov.totalMinted(),
            handler.ghostVerifiedMints(),
            "every token was minted by an account holding MINTER_ROLE at the time"
        );
    }

    /// @notice Only the admin changed roles or the token URI: every change
    /// the handler saw had an admin behind it, and the contract's roles and
    /// URIs are exactly the mirrors of those changes.
    function invariant_rolesAndUrisWereOnlyChangedByTheAdmin() public view {
        assertEq(handler.ghostRoleChangesWithoutAdmin(), 0, "only the admin changed roles");
        assertEq(handler.ghostUriChangesWithoutAdmin(), 0, "only the admin changed the URIs");
        for (uint256 i = 0; i < handler.actorCount(); i++) {
            address actor = handler.actor(i);
            assertEq(pov.hasRole(minterRole, actor), handler.ghostMinterRole(actor), "the minter role mirror");
            assertEq(pov.hasRole(adminRole, actor), handler.ghostAdminRole(actor), "the admin role mirror");
        }
        assertEq(pov.contractURI(), handler.ghostContractUri(), "the collection URI mirror");
        if (pov.totalMinted() > 0) {
            // `tokenURI` answers for a minted token only.
            assertEq(pov.tokenURI(1), handler.ghostTokenUri(), "the metadata URI mirror");
        }
    }

    /// @notice The contract's count of the UTC day in progress matches the
    /// handler's, the lazy rollover at each midnight included.
    function invariant_theDaysMintedCountMatchesTheHandler() public view {
        uint256 day = block.timestamp / 1 days;
        uint256 expected = day == handler.ghostCurrentDay() ? handler.ghostDayMinted() : 0;
        assertEq(pov.mintsToday(), expected, "the day's minted count matches the handler's");
    }

    /// @notice No mint ever happened past the day's cap in force at the
    /// time, and only the admin ever changed the cap.
    function invariant_theCapWasNeverPassedAndOnlyTheAdminChangedIt() public view {
        assertEq(handler.ghostCapViolations(), 0, "no mint happened past the day's cap");
        assertEq(handler.ghostCapChangesWithoutAdmin(), 0, "only the admin changed the daily cap");
        assertEq(pov.dailyCap(), handler.ghostDailyCap(), "the daily cap mirror");
    }

    /// @notice No transfer ever moved a token and no approval ever existed.
    function invariant_transfersAndApprovalsNeverHappen() public view {
        assertEq(handler.ghostTransfersSucceeded(), 0, "no transfer ever succeeded");
        assertEq(handler.ghostApprovalsSucceeded(), 0, "no approval ever succeeded");
        if (pov.totalMinted() > 0) {
            // The handler is the only caller, so no approval can exist
            // without one of its calls succeeding; spot-check the first
            // token all the same.
            address owner = pov.ownerOf(1);
            assertEq(pov.getApproved(1), address(0), "no per-token approval exists");
            assertFalse(pov.isApprovedForAll(owner, address(handler)), "no operator approval exists");
        }
    }
}
