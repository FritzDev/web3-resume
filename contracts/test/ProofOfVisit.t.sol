// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC4906} from "@openzeppelin/contracts/interfaces/IERC4906.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {IERC5192} from "../src/IERC5192.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @notice Unit tests for ProofOfVisit, written from the specification in
/// issue #19 and the EIPs it cites (ERC-721, ERC-165, ERC-5192, ERC-4906), not
/// from the implementation: every test names the rule it checks. Fuzz,
/// invariant and fork testing follow in #37.
contract ProofOfVisitTest is Test {
    /// @dev Interface ids as fixed by the EIPs. The ERC-5192 one is also
    /// asserted to equal the id computed from src/IERC5192.sol, so the
    /// interface file cannot drift from its EIP.
    bytes4 private constant _ERC721_INTERFACE_ID = 0x80ac58cd;
    bytes4 private constant _ERC721_METADATA_INTERFACE_ID = 0x5b5e139f;
    bytes4 private constant _ERC5192_INTERFACE_ID = 0xb45a3c0e;
    bytes4 private constant _ERC4906_INTERFACE_ID = 0x49064906;
    bytes4 private constant _ACCESS_CONTROL_INTERFACE_ID = 0x7965db0b;
    bytes4 private constant _ERC165_INTERFACE_ID = 0x01ffc9a7;

    address private admin;
    address private minter;
    ProofOfVisit private pov;
    // Cached because `pov.MINTER_ROLE()` and `pov.DEFAULT_ADMIN_ROLE()` are
    // external calls that would otherwise consume a registered `vm.prank`,
    // `vm.expectEmit` or `vm.expectRevert` waiting for the call under test.
    bytes32 private adminRole;
    bytes32 private minterRole;

    function setUp() public {
        admin = makeAddr("admin");
        minter = makeAddr("minter");
        pov = new ProofOfVisit(admin, minter);
        adminRole = pov.DEFAULT_ADMIN_ROLE();
        minterRole = pov.MINTER_ROLE();
    }

    // ------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------

    function test_constructorSetsTheCollectionIdentity() public view {
        assertEq(pov.name(), "Proof of Visit");
        assertEq(pov.symbol(), "POV");
    }

    function test_constructorSeparatesTheAdminFromTheRelayer() public view {
        assertTrue(pov.hasRole(adminRole, admin), "the admin holds DEFAULT_ADMIN_ROLE");
        assertTrue(pov.hasRole(minterRole, minter), "the relayer holds MINTER_ROLE");
        assertFalse(pov.hasRole(minterRole, admin), "the admin must not be able to mint");
        assertFalse(pov.hasRole(adminRole, minter), "the relayer must not manage roles");
    }

    function test_constructorRejectsAZeroAdmin() public {
        vm.expectRevert(ProofOfVisit.ZeroAdmin.selector);
        new ProofOfVisit(address(0), minter);
    }

    function test_constructorRejectsAZeroMinter() public {
        vm.expectRevert(ProofOfVisit.ZeroMinter.selector);
        new ProofOfVisit(admin, address(0));
    }

    // ------------------------------------------------------------------
    // Minting
    // ------------------------------------------------------------------

    function test_nothingIsMintedByDefault() public view {
        assertEq(pov.totalMinted(), 0);
    }

    function test_mintReturnsSequentialTokenIdsStartingAtOne() public {
        address firstVisitor = makeAddr("first-visitor");
        address secondVisitor = makeAddr("second-visitor");

        uint256 firstId = _mintTo(firstVisitor);
        uint256 secondId = _mintTo(secondVisitor);

        assertEq(firstId, 1, "the first token id is 1");
        assertEq(secondId, 2, "ids are sequential");
        assertEq(pov.ownerOf(firstId), firstVisitor);
        assertEq(pov.ownerOf(secondId), secondVisitor);
        assertEq(pov.totalMinted(), 2, "totalMinted counts every mint");
    }

    function test_mintGivesTheWalletExactlyOneToken() public {
        address visitor = makeAddr("visitor");

        _mintTo(visitor);

        assertEq(pov.balanceOf(visitor), 1);
    }

    function test_mintEmitsTransferAndLocked() public {
        address visitor = makeAddr("visitor");

        vm.expectEmit(true, true, true, true, address(pov));
        emit IERC721.Transfer(address(0), visitor, 1);
        vm.expectEmit(true, true, true, true, address(pov));
        emit IERC5192.Locked(1);

        _mintTo(visitor);
    }

    function test_mintIsRestrictedToTheMinterRole() public {
        address visitor = makeAddr("visitor");
        address bystander = makeAddr("bystander");

        vm.prank(bystander);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, bystander, minterRole)
        );
        pov.mint(visitor);

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, admin, minterRole)
        );
        pov.mint(visitor);
    }

    function test_mintRejectsTheZeroAddress() public {
        vm.prank(minter);
        vm.expectRevert(ProofOfVisit.ZeroMintRecipient.selector);
        pov.mint(address(0));
    }

    function test_mintRejectsAWalletThatAlreadyHoldsAToken() public {
        address visitor = makeAddr("visitor");
        _mintTo(visitor);

        vm.prank(minter);
        vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.AlreadyClaimed.selector, visitor));
        pov.mint(visitor);
    }

    function test_mintAcceptsAContractWalletWithoutCallingIt() public {
        // A contract with no IERC721Receiver implementation stands in for a
        // smart wallet: minting uses _mint, so the recipient is never called
        // back. If the contract ever switched to _safeMint, this test fails.
        ProofOfVisit smartWallet = new ProofOfVisit(admin, minter);

        uint256 tokenId = _mintTo(address(smartWallet));

        assertEq(pov.ownerOf(tokenId), address(smartWallet));
    }

    // ------------------------------------------------------------------
    // Soulbound: ERC-5192
    // ------------------------------------------------------------------

    function test_theErc5192InterfaceFileMatchesTheEipId() public pure {
        assertEq(uint32(type(IERC5192).interfaceId), uint32(_ERC5192_INTERFACE_ID), "IERC5192 drifted from EIP-5192");
    }

    function test_lockedIsTrueForAnExistingToken() public {
        address visitor = makeAddr("visitor");
        uint256 tokenId = _mintTo(visitor);

        assertTrue(pov.locked(tokenId), "every existing token is locked");
    }

    function test_lockedRevertsForAMissingToken() public {
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 1));
        pov.locked(1);
    }

    function test_theOwnerCannotTransferItsToken() public {
        address visitor = makeAddr("visitor");
        address recipient = makeAddr("recipient");
        uint256 tokenId = _mintTo(visitor);

        vm.prank(visitor);
        vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.TransferForbidden.selector, visitor, recipient, tokenId));
        pov.transferFrom(visitor, recipient, tokenId);

        assertEq(pov.ownerOf(tokenId), visitor, "ownership never changes");
    }

    function test_theOwnerCannotSafeTransferItsToken() public {
        address visitor = makeAddr("visitor");
        address recipient = makeAddr("recipient");
        uint256 tokenId = _mintTo(visitor);

        vm.prank(visitor);
        vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.TransferForbidden.selector, visitor, recipient, tokenId));
        pov.safeTransferFrom(visitor, recipient, tokenId);
    }

    function test_aTransferToTheZeroAddressReverts() public {
        address visitor = makeAddr("visitor");
        uint256 tokenId = _mintTo(visitor);

        vm.prank(visitor);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(0)));
        pov.transferFrom(visitor, address(0), tokenId);
    }

    function test_theTransferOfAMissingTokenReverts() public {
        address visitor = makeAddr("visitor");
        address recipient = makeAddr("recipient");

        vm.prank(visitor);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 42));
        pov.transferFrom(visitor, recipient, 42);
    }

    function test_theOwnerCannotApprove() public {
        address visitor = makeAddr("visitor");
        address operator = makeAddr("operator");
        uint256 tokenId = _mintTo(visitor);

        vm.prank(visitor);
        vm.expectRevert(ProofOfVisit.ApprovalForbidden.selector);
        pov.approve(operator, tokenId);
    }

    function test_theOwnerCannotApproveForAll() public {
        address visitor = makeAddr("visitor");
        address operator = makeAddr("operator");
        _mintTo(visitor);

        vm.prank(visitor);
        vm.expectRevert(ProofOfVisit.ApprovalForbidden.selector);
        pov.setApprovalForAll(operator, true);
    }

    function test_marketplacesSeeNoApprovalWhatsoever() public {
        address visitor = makeAddr("visitor");
        address operator = makeAddr("operator");
        uint256 tokenId = _mintTo(visitor);

        assertEq(pov.getApproved(tokenId), address(0), "no per-token approval can exist");
        assertFalse(pov.isApprovedForAll(visitor, operator), "no operator approval can exist");
    }

    // ------------------------------------------------------------------
    // Interfaces
    // ------------------------------------------------------------------

    function test_supportsInterfaceAnswersEveryErcTheContractImplements() public view {
        assertTrue(pov.supportsInterface(_ERC721_INTERFACE_ID), "ERC-721");
        assertTrue(pov.supportsInterface(_ERC721_METADATA_INTERFACE_ID), "ERC-721 Metadata");
        assertTrue(pov.supportsInterface(_ERC5192_INTERFACE_ID), "ERC-5192 (soulbound)");
        assertTrue(pov.supportsInterface(_ERC4906_INTERFACE_ID), "ERC-4906 (metadata update)");
        assertTrue(pov.supportsInterface(_ACCESS_CONTROL_INTERFACE_ID), "AccessControl");
        assertTrue(pov.supportsInterface(_ERC165_INTERFACE_ID), "ERC-165");
        assertFalse(pov.supportsInterface(0xffffffff), "an unknown interface is not supported");
    }

    // ------------------------------------------------------------------
    // Roles
    // ------------------------------------------------------------------

    function test_theAdminRoleAdministersEveryRole() public view {
        assertEq(pov.getRoleAdmin(adminRole), adminRole);
        assertEq(pov.getRoleAdmin(minterRole), adminRole);
    }

    function test_grantRoleIsRestrictedToTheAdmin() public {
        address bystander = makeAddr("bystander");
        address newRelayer = makeAddr("new-relayer");

        vm.prank(bystander);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, bystander, adminRole)
        );
        pov.grantRole(minterRole, newRelayer);
    }

    function test_theAdminCanGrantTheMinterRoleToANewRelayer() public {
        address newRelayer = makeAddr("new-relayer");
        address visitor = makeAddr("visitor");

        vm.expectEmit(true, true, true, true, address(pov));
        emit IAccessControl.RoleGranted(minterRole, newRelayer, admin);
        vm.prank(admin);
        pov.grantRole(minterRole, newRelayer);

        vm.prank(newRelayer);
        assertEq(pov.mint(visitor), 1, "the new relayer can mint");
    }

    function test_theAdminCanRevokeTheMinterRole() public {
        address visitor = makeAddr("visitor");

        vm.expectEmit(true, true, true, true, address(pov));
        emit IAccessControl.RoleRevoked(minterRole, minter, admin);
        vm.prank(admin);
        pov.revokeRole(minterRole, minter);

        vm.prank(minter);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, minter, minterRole)
        );
        pov.mint(visitor);
    }

    function test_revokeRoleIsRestrictedToTheAdmin() public {
        vm.prank(minter);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, minter, adminRole)
        );
        pov.revokeRole(minterRole, minter);
    }

    function test_aHolderCanRenounceItsOwnRoleOnly() public {
        address otherRelayer = makeAddr("other-relayer");

        vm.expectEmit(true, true, true, true, address(pov));
        emit IAccessControl.RoleRevoked(minterRole, minter, minter);
        vm.prank(minter);
        pov.renounceRole(minterRole, minter);

        vm.prank(minter);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, minter, minterRole)
        );
        pov.mint(makeAddr("visitor"));

        vm.prank(minter);
        vm.expectRevert(IAccessControl.AccessControlBadConfirmation.selector);
        pov.renounceRole(minterRole, otherRelayer);
    }

    function test_theAdminCanRenounceItsOwnRoleLast() public {
        vm.prank(admin);
        pov.renounceRole(adminRole, admin);

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, admin, adminRole)
        );
        pov.grantRole(minterRole, makeAddr("new-relayer"));
    }

    // ------------------------------------------------------------------
    // Metadata
    // ------------------------------------------------------------------

    function test_tokenURIIsEmptyUntilTheAdminSetsIt() public {
        address visitor = makeAddr("visitor");
        uint256 tokenId = _mintTo(visitor);

        assertEq(pov.tokenURI(tokenId), "");
    }

    function test_theTokenURIIsSharedByEveryToken() public {
        address firstVisitor = makeAddr("first-visitor");
        address secondVisitor = makeAddr("second-visitor");
        vm.prank(admin);
        pov.setTokenURI("ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi");

        uint256 firstId = _mintTo(firstVisitor);
        uint256 secondId = _mintTo(secondVisitor);

        assertEq(pov.tokenURI(firstId), "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi");
        assertEq(pov.tokenURI(secondId), pov.tokenURI(firstId), "every token shares the one URI");
    }

    function test_tokenURIRevertsForAMissingToken() public {
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 1));
        pov.tokenURI(1);
    }

    function test_setTokenURIIsRestrictedToTheAdmin() public {
        vm.prank(minter);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, minter, adminRole)
        );
        pov.setTokenURI("ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi");
    }

    function test_setTokenURIEmitsItsEventAndTheErc4906Refresh() public {
        string memory uri = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

        vm.expectEmit(true, true, true, true, address(pov));
        emit ProofOfVisit.TokenURIUpdated(uri);
        vm.expectEmit(true, true, true, true, address(pov));
        // The refresh spans every possible id, so marketplaces drop their
        // cache of tokens minted before the change.
        emit IERC4906.BatchMetadataUpdate(0, type(uint256).max);

        vm.prank(admin);
        pov.setTokenURI(uri);
    }

    function test_contractURIIsEmptyUntilTheAdminSetsIt() public view {
        assertEq(pov.contractURI(), "");
    }

    function test_theAdminCanSetTheContractURI() public {
        string memory uri = "https://resume.example/contract.json";

        vm.expectEmit(true, true, true, true, address(pov));
        // ERC-7572's event carries no arguments; marketplaces re-read
        // `contractURI()` when they see it.
        emit ProofOfVisit.ContractURIUpdated();
        vm.prank(admin);
        pov.setContractURI(uri);

        assertEq(pov.contractURI(), uri);
    }

    function test_setContractURIIsRestrictedToTheAdmin() public {
        vm.prank(minter);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, minter, adminRole)
        );
        pov.setContractURI("https://resume.example/contract.json");
    }

    /// @dev Mints a token to `wallet` as the relayer and returns its id.
    function _mintTo(address wallet) internal returns (uint256 tokenId) {
        vm.prank(minter);
        tokenId = pov.mint(wallet);
    }
}
