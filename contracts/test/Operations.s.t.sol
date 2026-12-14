/// @notice Shared fixture: a deployed contract plus the deployment file the
/// operation scripts read. Not a test contract; the tests inherit it.
contract OperationsFixture is Test {
    /// @dev In a test, broadcast transactions run as Foundry's default
    /// sender, so the admin under test signs with it. This well-known
    /// development address is not a secret.
    address internal constant _SIGNER = 0x1804c8AB1F12E6bbf3894d4083f33e07309d1f38;
    string internal constant _URI = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
    string internal constant _COMMIT = "a11ce00000000000000000000000000000000001";
    string internal constant _DEPLOY_TX = "0x0000000000000000000000000000000000000000000000000000000000000001";

    address internal relayer;

    function setUp() public virtual {
        relayer = makeAddr("relayer");
    }

    /// @dev Deploys with the broadcast sender as admin, so the scripts accept
    /// the test's signer.
    function _deployed(string memory name) internal returns (ProofOfVisit pov, string memory file) {
        return _deployedAs(name, _SIGNER, relayer);
    }

    function _deployedAs(string memory name, address admin, address minter)
        internal
        returns (ProofOfVisit pov, string memory file)
    {
        pov = new ProofOfVisit(admin, minter);
        // The contract under test is one being operated on, so its cap is
        // open the way a live deployment's is; the paused default is the
        // contract's own suite's and the fork tests' to check.
        vm.prank(admin);
        pov.setDailyCap(type(uint256).max);
        (string memory compiler, string memory evm) = Deployments.versions(vm);
        string memory dir = string.concat("test/.tmp/ops-", name);
        if (vm.exists(dir)) vm.removeDir(dir, true);
        vm.createDir(dir, true);
        file = string.concat(dir, "/31337.json");
        string memory json = string.concat(
            '{"chainId":31337,',
            '"name":"Test Chain",',
            '"address":"',
            vm.toString(address(pov)),
            '",',
            '"deployBlock":1,',
            '"transactionHash":"',
            _DEPLOY_TX,
            '",'
        );
        json = string.concat(json, '"gitCommit":"', _COMMIT, '",', '"compilerVersion":"', compiler, '",');
        json = string.concat(
            json,
            '"evmVersion":"',
            evm,
            '",',
            '"admin":"',
            vm.toString(admin),
            '",',
            '"minter":"',
            vm.toString(minter),
            '",'
        );
        json = string.concat(json, '"tokenUri":"', _URI, '"}');
        vm.writeFile(file, json);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Deployments} from "../script/Deployments.sol";
import {GrantMinter} from "../script/GrantMinter.s.sol";
import {RevokeMinter} from "../script/RevokeMinter.s.sol";
import {SetTokenURI} from "../script/SetTokenURI.s.sol";
import {SetDailyCap} from "../script/SetDailyCap.s.sol";
import {ScriptInputs} from "../script/ScriptInputs.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @notice The relayer-rotation and metadata scripts: each changes the state
/// it names, and each refusal gets the input that triggers it. The
/// deployment file is written by the tests in the format the deploy script
/// records, against a contract really deployed in the test.
contract GrantMinterScriptTest is OperationsFixture {
    GrantMinter private _script;

    function setUp() public override {
        super.setUp();
        _script = new GrantMinter();
    }

    function test_grantsTheMinterRoleToTheNewRelayer() public {
        (ProofOfVisit pov, string memory file) = _deployed("grant");
        address relayer = makeAddr("new-relayer");

        _script._run(file, relayer);

        assertTrue(pov.hasRole(pov.MINTER_ROLE(), relayer), "the new relayer mints");
    }

    function test_refusesToGrantTheAdminTheMinterRole() public {
        (, string memory file) = _deployed("grant-admin");

        vm.expectRevert(abi.encodeWithSelector(GrantMinter.TargetIsAdmin.selector, _SIGNER));
        _script._run(file, _SIGNER);
    }

    function test_refusesToGrantTheCurrentAdminTheMinterRole() public {
        (ProofOfVisit pov, string memory file) = _deployed("grant-current-admin");
        // The admin role moved after the deployment; the recorded admin
        // still signs, so only the on-chain check can refuse.
        address rotated = makeAddr("rotated-admin");
        // Cached before the pranks: reading the role inside the call would
        // consume the registered prank.
        bytes32 adminRole = pov.DEFAULT_ADMIN_ROLE();
        vm.prank(_SIGNER);
        pov.grantRole(adminRole, rotated);
        vm.prank(rotated);
        pov.revokeRole(adminRole, _SIGNER);

        vm.expectRevert(abi.encodeWithSelector(GrantMinter.TargetIsAdmin.selector, rotated));
        _script._run(file, rotated);
    }

    function test_refusesToGrantASecondTime() public {
        (, string memory file) = _deployed("grant-twice");
        address relayer = makeAddr("twice-relayer");
        _script._run(file, relayer);

        vm.expectRevert(abi.encodeWithSelector(GrantMinter.AlreadyMinter.selector, relayer));
        _script._run(file, relayer);
    }

    function test_refusesASignerWhoIsNotTheAdmin() public {
        address admin = makeAddr("real-admin");
        (ProofOfVisit pov, string memory file) = _deployedAs("grant-not-admin", admin, relayer);
        // Cached before the cheatcode: reading it inside the arguments would
        // consume the registered expectation (see ProofOfVisit.t.sol).
        bytes32 adminRole = pov.DEFAULT_ADMIN_ROLE();

        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, _SIGNER, adminRole)
        );
        _script._run(file, makeAddr("new-relayer"));
    }

    function test_refusesAChainWithoutARecordedDeployment() public {
        string memory file = "test/.tmp/ops-none/31337.json";
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.MissingDeployment.selector, file));
        _script._run(file, makeAddr("new-relayer"));
    }
}

contract RevokeMinterScriptTest is OperationsFixture {
    RevokeMinter private _script;

    function setUp() public override {
        super.setUp();
        _script = new RevokeMinter();
    }

    function test_revokesTheMinterRoleFromTheRetiringRelayer() public {
        (ProofOfVisit pov, string memory file) = _deployed("revoke");

        _script._run(file, relayer);

        assertFalse(pov.hasRole(pov.MINTER_ROLE(), relayer), "the old relayer cannot mint");
    }

    function test_refusesToRevokeAnAddressThatIsNotAMinter() public {
        (, string memory file) = _deployed("revoke-not-a-minter");
        address bystander = makeAddr("bystander");

        vm.expectRevert(abi.encodeWithSelector(RevokeMinter.NotAMinter.selector, bystander));
        _script._run(file, bystander);
    }

    function test_refusesASignerWhoIsNotTheAdmin() public {
        address admin = makeAddr("real-admin");
        (ProofOfVisit pov, string memory file) = _deployedAs("revoke-not-admin", admin, relayer);
        bytes32 adminRole = pov.DEFAULT_ADMIN_ROLE();

        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, _SIGNER, adminRole)
        );
        _script._run(file, relayer);
    }

    function test_refusesAChainWithoutARecordedDeployment() public {
        string memory file = "test/.tmp/ops-none/31337.json";
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.MissingDeployment.selector, file));
        _script._run(file, relayer);
    }
}

contract SetTokenURIScriptTest is OperationsFixture {
    SetTokenURI private _script;

    function setUp() public override {
        super.setUp();
        _script = new SetTokenURI();
    }

    function test_setsTheMetadataUriEveryTokenAnswersWith() public {
        (ProofOfVisit pov, string memory file) = _deployed("set-uri");
        string memory uri = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

        _script._run(file, uri);

        // `tokenURI` answers for a minted token only, so read the change back
        // the way a visitor's claim would.
        vm.prank(relayer);
        uint256 tokenId = pov.mint(makeAddr("visitor"));
        assertEq(pov.tokenURI(tokenId), uri, "every token answers with the new URI");
    }

    function test_refusesASignerWhoIsNotTheAdmin() public {
        address admin = makeAddr("real-admin");
        (ProofOfVisit pov, string memory file) = _deployedAs("set-uri-not-admin", admin, relayer);
        bytes32 adminRole = pov.DEFAULT_ADMIN_ROLE();

        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, _SIGNER, adminRole)
        );
        _script._run(file, "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi");
    }

    function test_refusesATokenUriThatWouldNotValidate() public {
        (, string memory file) = _deployed("set-uri-bad");

        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.InvalidInput.selector,
                "POV_TOKEN_URI",
                "must start with ipfs://, https:// or ar:// and contain no whitespace"
            )
        );
        _script._run(file, "not-a-uri");
    }

    function test_refusesAChainWithoutARecordedDeployment() public {
        string memory file = "test/.tmp/ops-none/31337.json";
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.MissingDeployment.selector, file));
        _script._run(file, "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi");
    }
}

contract SetDailyCapScriptTest is OperationsFixture {
    SetDailyCap private _script;

    function setUp() public override {
        super.setUp();
        _script = new SetDailyCap();
    }

    function test_setsTheDaysMintCap() public {
        (ProofOfVisit pov, string memory file) = _deployed("set-cap");

        _script._run(file, 100);

        assertEq(pov.dailyCap(), 100, "the cap reads back");
    }

    function test_zeroPausesMinting() public {
        (ProofOfVisit pov, string memory file) = _deployed("set-cap-zero");
        // The wallet is computed before the prank: `makeAddr` is a
        // cheatcode call that would otherwise consume it.
        address visitor = makeAddr("paused-visitor");

        _script._run(file, 0);

        assertEq(pov.dailyCap(), 0, "the pause reads back");
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(ProofOfVisit.DailyCapExceeded.selector, 0));
        pov.mint(visitor);
    }

    function test_refusesASignerWhoIsNotTheAdmin() public {
        address admin = makeAddr("real-admin");
        (ProofOfVisit pov, string memory file) = _deployedAs("set-cap-not-admin", admin, relayer);
        bytes32 adminRole = pov.DEFAULT_ADMIN_ROLE();

        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, _SIGNER, adminRole)
        );
        _script._run(file, 100);
    }

    function test_refusesAChainWithoutARecordedDeployment() public {
        string memory file = "test/.tmp/ops-none/31337.json";
        vm.expectRevert(abi.encodeWithSelector(ScriptInputs.MissingDeployment.selector, file));
        _script._run(file, 100);
    }
}
