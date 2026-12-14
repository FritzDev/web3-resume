// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Deployments} from "../script/Deployments.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {ScriptInputs} from "../script/ScriptInputs.sol";
import {ProofOfVisit} from "../src/ProofOfVisit.sol";

/// @notice The deploy script, tested like the contract: every rule it
/// enforces gets a test that proves it, and every refusal gets the input that
/// triggers it. The two steps of a deployment run against the test chain,
/// with the broadcast receipts written by hand from the shape forge writes
/// them in, so no network and no key are needed.
contract DeployScriptTest is Test {
    /// @dev In a test, broadcast transactions run as Foundry's default
    /// sender, so the admin under test signs with it. This well-known
    /// development address is not a secret.
    address private constant _SIGNER = 0x1804c8AB1F12E6bbf3894d4083f33e07309d1f38;
    string private constant _URI = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
    string private constant _COMMIT = "a11ce00000000000000000000000000000000001";
    string private constant _DEPLOY_TX = "0x0000000000000000000000000000000000000000000000000000000000000001";
    string private constant _URI_TX = "0x0000000000000000000000000000000000000000000000000000000000000002";
    string private constant _REDEPLOY_TX = "0x0000000000000000000000000000000000000000000000000000000000000003";

    Deploy private _script;
    string private _group;
    uint256 private _case;

    function setUp() public {
        _script = new Deploy();
    }

    // ------------------------------------------------------------------
    // Step 1: the deploy phase
    // ------------------------------------------------------------------

    function test_deployPhaseDeploysWithTheRecordedState() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("deploy");

        ProofOfVisit pov = _script._run(c, _deploymentFile(dir), _missingBroadcastFile(dir));

        bytes32 adminRole = pov.DEFAULT_ADMIN_ROLE();
        bytes32 minterRole = pov.MINTER_ROLE();
        assertTrue(pov.hasRole(adminRole, c.admin), "the admin holds DEFAULT_ADMIN_ROLE");
        assertTrue(pov.hasRole(minterRole, c.minter), "the relayer holds MINTER_ROLE");
        assertFalse(pov.hasRole(minterRole, c.admin), "the admin cannot mint");
        assertFalse(pov.hasRole(adminRole, c.minter), "the relayer cannot manage roles");
        assertEq(pov.totalMinted(), 0, "nothing is minted");
        assertEq(pov.dailyCap(), 0, "a fresh deployment mints nothing until the admin opens the cap");
        // `tokenURI` answers for a minted token only, so prove the URI the
        // way a visitor's claim would read it: the admin opens the day's cap
        // first, exactly the way the operation script will.
        vm.prank(c.admin);
        pov.setDailyCap(1);
        vm.prank(c.minter);
        uint256 tokenId = pov.mint(makeAddr("visitor"));
        assertEq(pov.tokenURI(tokenId), c.tokenUri, "the token URI was set before any mint");

        _cleanup(dir);
    }

    function test_deployPhaseRefusesASignerWhoIsNotTheAdmin() public {
        Deploy.Config memory c = _config();
        // A signer that is not the admin the inputs name: the deployment
        // constructor still runs, but `setTokenURI` is restricted to the
        // admin, so the simulation fails before anything is broadcast.
        c.admin = makeAddr("another-admin");
        string memory dir = _freshDir("not-admin");

        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, _SIGNER, bytes32(0))
        );
        _script._run(c, _deploymentFile(dir), _missingBroadcastFile(dir));

        _cleanup(dir);
    }

    // ------------------------------------------------------------------
    // Step 2: verifying the broadcast and writing the record
    // ------------------------------------------------------------------

    function test_finalizeChecksTheChainAndWritesTheRecord() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("finalize");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit pov = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(pov, c, _DEPLOY_TX, "0x2", _URI_TX));

        ProofOfVisit recorded = _script._run(c, deploymentFile, broadcastFile);

        assertEq(address(recorded), address(pov), "the record names the deployed contract");
        Deployments.Deployment memory d = Deployments.parseFile(vm, deploymentFile);
        assertEq(d.chainId, c.chainId, "chainId");
        assertEq(d.name, c.chainName, "name");
        assertEq(d.contractAddress, address(pov), "address");
        assertEq(d.deployBlock, 2, "deployBlock");
        assertEq(d.transactionHash, _DEPLOY_TX, "transactionHash");
        assertEq(d.gitCommit, c.gitCommit, "gitCommit");
        assertEq(d.compilerVersion, _solc(), "compilerVersion");
        assertEq(d.evmVersion, _evmVersion(), "evmVersion");
        assertEq(d.admin, c.admin, "admin");
        assertEq(d.minter, c.minter, "minter");
        assertEq(d.tokenUri, c.tokenUri, "tokenUri");

        _cleanup(dir);
    }

    function test_aRecordedDeploymentWithAnUnusableBroadcastIsNotRedeployed() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("recorded-unusable");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit pov = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(pov, c, _DEPLOY_TX, "0x2", _URI_TX));
        _script._run(c, deploymentFile, broadcastFile);

        // The record stands and the leftover broadcast is unusable: force is
        // the only way past a recorded deployment.
        vm.writeFile(broadcastFile, "not json");
        vm.expectRevert(abi.encodeWithSelector(Deploy.DeploymentAlreadyRecorded.selector, deploymentFile));
        _script._run(c, deploymentFile, broadcastFile);

        _cleanup(dir);
    }

    function test_finalizeRefusesAContractInTheWrongState() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("wrong-state");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        // The broadcast names a real contract, and its arguments and receipt
        // match, but the contract was deployed with another admin: recording
        // it would describe a contract that does not exist.
        ProofOfVisit other = new ProofOfVisit(makeAddr("other-admin"), makeAddr("other-minter"));
        vm.writeFile(broadcastFile, _broadcastJson(other, c, _DEPLOY_TX, "0x2", _URI_TX));

        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.OperationCheckFailed.selector, "the admin does not hold DEFAULT_ADMIN_ROLE"
            )
        );
        _script._run(c, deploymentFile, broadcastFile);

        _cleanup(dir);
    }

    function test_finalizeRefusesEachWrongDeployedState() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("wrong-states");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);
        bytes32 adminRole;
        bytes32 minterRole;

        // The recorded minter does not hold MINTER_ROLE.
        ProofOfVisit noMinter = new ProofOfVisit(c.admin, makeAddr("not-the-minter"));
        vm.writeFile(broadcastFile, _broadcastJson(noMinter, c, _DEPLOY_TX, "0x2", _URI_TX));
        vm.expectRevert(
            abi.encodeWithSelector(ScriptInputs.OperationCheckFailed.selector, "the minter does not hold MINTER_ROLE")
        );
        _script._run(c, deploymentFile, broadcastFile);

        // The admin also holds MINTER_ROLE.
        ProofOfVisit adminMints = new ProofOfVisit(c.admin, c.minter);
        minterRole = adminMints.MINTER_ROLE();
        vm.prank(c.admin);
        adminMints.grantRole(minterRole, c.admin);
        vm.writeFile(broadcastFile, _broadcastJson(adminMints, c, _DEPLOY_TX, "0x2", _URI_TX));
        vm.expectRevert(
            abi.encodeWithSelector(ScriptInputs.OperationCheckFailed.selector, "the admin must not hold MINTER_ROLE")
        );
        _script._run(c, deploymentFile, broadcastFile);

        // The minter also holds DEFAULT_ADMIN_ROLE.
        ProofOfVisit minterAdmins = new ProofOfVisit(c.admin, c.minter);
        adminRole = minterAdmins.DEFAULT_ADMIN_ROLE();
        vm.prank(c.admin);
        minterAdmins.grantRole(adminRole, c.minter);
        vm.writeFile(broadcastFile, _broadcastJson(minterAdmins, c, _DEPLOY_TX, "0x2", _URI_TX));
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.OperationCheckFailed.selector, "the minter must not hold DEFAULT_ADMIN_ROLE"
            )
        );
        _script._run(c, deploymentFile, broadcastFile);

        // A token was minted before the deployment was recorded.
        ProofOfVisit minted = new ProofOfVisit(c.admin, c.minter);
        vm.prank(c.admin);
        minted.setDailyCap(1);
        vm.prank(c.minter);
        minted.mint(makeAddr("early-visitor"));
        vm.writeFile(broadcastFile, _broadcastJson(minted, c, _DEPLOY_TX, "0x2", _URI_TX));
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.OperationCheckFailed.selector, "tokens were minted before the deployment was recorded"
            )
        );
        _script._run(c, deploymentFile, broadcastFile);

        _cleanup(dir);
    }

    function test_aRecordedDeploymentIsNotDeployedOverAgain() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("recorded");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit pov = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(pov, c, _DEPLOY_TX, "0x2", _URI_TX));
        _script._run(c, deploymentFile, broadcastFile);

        // Rerunning the command after the record is written refuses, even
        // with the broadcast receipts still on disk.
        vm.expectRevert(abi.encodeWithSelector(Deploy.DeploymentAlreadyRecorded.selector, deploymentFile));
        _script._run(c, deploymentFile, broadcastFile);

        _cleanup(dir);
    }

    function test_aNewerBroadcastOverwritesTheStaleRecord() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("newer");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit first = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(first, c, _DEPLOY_TX, "0x2", _URI_TX));
        _script._run(c, deploymentFile, broadcastFile);

        // A forced redeploy broadcasts a second deployment...
        c.force = true;
        ProofOfVisit second = _script._run(c, deploymentFile, broadcastFile);
        vm.writeFile(broadcastFile, _broadcastJson(second, c, _REDEPLOY_TX, "0x5", _URI_TX));

        // ...and the next run records it over the first, without the flag.
        c.force = false;
        _script._run(c, deploymentFile, broadcastFile);
        Deployments.Deployment memory d = Deployments.parseFile(vm, deploymentFile);
        assertEq(d.contractAddress, address(second), "the record names the newer deployment");
        assertEq(d.transactionHash, _REDEPLOY_TX, "the record holds the newer transaction");
        assertEq(d.deployBlock, 5, "the record holds the newer block");

        _cleanup(dir);
    }

    function test_forceDeploysDespiteARecordedFile() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("force");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit first = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(first, c, _DEPLOY_TX, "0x2", _URI_TX));
        _script._run(c, deploymentFile, broadcastFile);
        vm.removeFile(broadcastFile);

        c.force = true;
        ProofOfVisit second = _script._run(c, deploymentFile, broadcastFile);
        assertTrue(address(second) != address(first), "force deploys a fresh contract");
        Deployments.Deployment memory d = Deployments.parseFile(vm, deploymentFile);
        assertEq(d.contractAddress, address(first), "the stale record is untouched by the deploy phase");

        _cleanup(dir);
    }

    function test_anOlderBroadcastNeverOverwritesTheRecord() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("older-broadcast");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        // An older deployment is broadcast (block 1) and recorded.
        ProofOfVisit older = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        string memory olderJson = _broadcastJson(older, c, _REDEPLOY_TX, "0x1", _URI_TX);
        vm.writeFile(broadcastFile, olderJson);
        _script._run(c, deploymentFile, broadcastFile);

        // A newer deployment takes its place in the record (block 2).
        c.force = true;
        ProofOfVisit newer = _script._run(c, deploymentFile, broadcastFile);
        vm.writeFile(broadcastFile, _broadcastJson(newer, c, _DEPLOY_TX, "0x2", _URI_TX));
        c.force = false;
        _script._run(c, deploymentFile, broadcastFile);

        // The older broadcast returns (a leftover from another checkout):
        // without force it is refused, never recorded over the record.
        vm.writeFile(broadcastFile, olderJson);
        vm.expectRevert(
            abi.encodeWithSelector(Deploy.StaleBroadcast.selector, deploymentFile, _DEPLOY_TX, _REDEPLOY_TX)
        );
        _script._run(c, deploymentFile, broadcastFile);
        assertEq(
            Deployments.parseFile(vm, deploymentFile).transactionHash,
            _DEPLOY_TX,
            "the record still names the newer deployment"
        );

        // Force is the way past it: a fresh deployment is broadcast.
        c.force = true;
        ProofOfVisit fresh = _script._run(c, deploymentFile, broadcastFile);
        assertTrue(address(fresh) != address(newer), "force deploys past the older broadcast");

        _cleanup(dir);
    }

    function test_aRecordThatCannotBeReadIsOnlyForcedPast() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("unreadable-record");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit pov = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(pov, c, _DEPLOY_TX, "0x2", _URI_TX));
        _script._run(c, deploymentFile, broadcastFile);

        // The record is corrupted: even the broadcast that was recorded can
        // no longer be proven against it, so nothing is recorded again.
        vm.writeFile(deploymentFile, "{\n");
        vm.expectRevert(abi.encodeWithSelector(Deploy.StaleBroadcast.selector, deploymentFile, "", _DEPLOY_TX));
        _script._run(c, deploymentFile, broadcastFile);

        // Force deploys without reading the file.
        c.force = true;
        ProofOfVisit fresh = _script._run(c, deploymentFile, broadcastFile);
        assertTrue(address(fresh) != address(pov), "force deploys past the unreadable record");

        _cleanup(dir);
    }

    function test_forceDeploysDespiteARecordThatNoLongerValidates() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("stale-record");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit first = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(first, c, _DEPLOY_TX, "0x2", _URI_TX));
        _script._run(c, deploymentFile, broadcastFile);

        // The pinned compiler moves: the committed record no longer
        // validates, and the redeploy it calls for must not depend on it.
        vm.writeFile(
            deploymentFile,
            _mutate(
                vm.readFile(deploymentFile),
                string.concat('"compilerVersion": "', _solc(), '"'),
                '"compilerVersion": "0.8.29"'
            )
        );
        vm.expectRevert(
            abi.encodeWithSelector(
                Deployments.InvalidDeployment.selector,
                deploymentFile,
                string.concat("compilerVersion must be ", _solc())
            )
        );
        this.parseDeploymentFile(deploymentFile);

        c.force = true;
        ProofOfVisit second = _script._run(c, deploymentFile, broadcastFile);
        assertTrue(address(second) != address(first), "force deploys past the stale record");

        // Once the fresh broadcast is mined, the plain rerun records over
        // the file the full check refuses.
        vm.writeFile(broadcastFile, _broadcastJson(second, c, _REDEPLOY_TX, "0x9", _URI_TX));
        c.force = false;
        _script._run(c, deploymentFile, broadcastFile);
        assertEq(
            Deployments.parseFile(vm, deploymentFile).transactionHash,
            _REDEPLOY_TX,
            "the rerun replaces the stale record"
        );

        _cleanup(dir);
    }

    // ------------------------------------------------------------------
    // Step 2 refusals: broadcasts that cannot be recorded
    // ------------------------------------------------------------------

    function test_finalizeRefusesAFailedDeploymentTransaction() public {
        _group = "failed-tx";
        Deploy.Config memory c = _config();
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        // Receipt 0 is the only one with a block number between status and hash.
        _expectBroadcastProblem(
            _mutate(json, '{"status":"0x1","blockNumber"', '{"status":"0x0","blockNumber"'),
            "the deployment transaction failed on-chain"
        );
    }

    function test_finalizeRefusesAnUnconfirmedDeploymentTransaction() public {
        _group = "pending-tx";
        Deploy.Config memory c = _config();
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        // Renaming receipt 0's status key leaves the transaction without a
        // receipt the script can read. Receipt 1 has no block number, so the
        // target text is unique.
        _expectBroadcastProblem(
            _mutate(json, '{"status":"0x1","blockNumber"', '{"pendingStatus":"0x1","blockNumber"'),
            "the deployment transaction has no receipt yet; rerun the command with --resume"
        );
    }

    function test_finalizeRefusesAFailedSetTokenUriTransaction() public {
        _group = "failed-uri-tx";
        Deploy.Config memory c = _config();
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        // Receipt 1 is the only one whose object starts with the hash of the
        // setTokenURI transaction.
        _expectBroadcastProblem(
            _mutate(
                json,
                string.concat('{"status":"0x1","transactionHash":"', _URI_TX),
                string.concat('{"status":"0x0","transactionHash":"', _URI_TX)
            ),
            "the setTokenURI transaction failed on-chain"
        );
    }

    function test_finalizeRefusesAnUnconfirmedSetTokenUriTransaction() public {
        _group = "pending-uri-tx";
        Deploy.Config memory c = _config();
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        _expectBroadcastProblem(
            _mutate(json, string.concat(',{"status":"0x1","transactionHash":"', _URI_TX, '"}]}'), "]}"),
            "the setTokenURI transaction has no receipt yet; rerun the command with --resume"
        );
    }

    function test_finalizeRefusesASetTokenUriCallToAnotherContract() public {
        _group = "wrong-uri-target";
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("deployed-wrong-uri-target");
        ProofOfVisit pov = _script._run(c, _deploymentFile(dir), _missingBroadcastFile(dir));
        string memory json = _broadcastJson(pov, c, _DEPLOY_TX, "0x2", _URI_TX);
        _cleanup(dir);
        _expectBroadcastProblem(
            _mutate(
                json,
                string.concat('"function":"setTokenURI(string)","contractAddress":"', vm.toString(address(pov))),
                '"function":"setTokenURI(string)","contractAddress":"0x0000000000000000000000000000000000000009'
            ),
            "transactions[1] did not call the deployed contract"
        );
    }

    function test_finalizeRefusesASetTokenUriReceiptFromAnotherTransaction() public {
        _group = "uri-receipt-mismatch";
        Deploy.Config memory c = _config();
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        _expectBroadcastProblem(
            _mutate(
                json,
                string.concat('{"status":"0x1","transactionHash":"', _URI_TX),
                string.concat(
                    '{"status":"0x1","transactionHash":"0x0000000000000000000000000000000000000000000000000000000000000009'
                )
            ),
            "receipts[1] does not match transactions[1]"
        );
    }

    function test_finalizeRefusesABroadcastWithMoreThanTheTwoTransactions() public {
        _group = "third-tx";
        Deploy.Config memory c = _config();
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        _expectBroadcastProblem(
            _mutate(
                json,
                '"]}],"receipts"',
                '"]},{"hash":"0x0000000000000000000000000000000000000000000000000000000000000004","transactionType":"CALL"}],"receipts"'
            ),
            "the broadcast holds more than the two deployment transactions"
        );
    }

    function test_finalizeRefusesABroadcastFromAnotherChain() public {
        _group = "wrong-chain";
        Deploy.Config memory c = _config();
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        _expectBroadcastProblem(_mutate(json, '"chain":31337', '"chain":999'), "chain does not match the RPC chain id");
    }

    function test_finalizeRefusesABroadcastWithoutACommit() public {
        _group = "no-commit";
        Deploy.Config memory c = _config();
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        _expectBroadcastProblem(_mutate(json, '"commit":"a11ce00"', '"commit":""'), "no git commit recorded");
    }

    /// @dev Every field the broadcast reader validates has a refusal that
    /// names it; removing or corrupting one field at a time keeps the others
    /// valid so only the check under test fires.
    function test_finalizeRefusesMalformedBroadcastFields() public {
        _group = "broadcast-fields";
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("broadcast-fields-source");
        ProofOfVisit pov = _script._run(c, _deploymentFile(dir), _missingBroadcastFile(dir));
        _cleanup(dir);
        string memory json = _broadcastJson(pov, c, _DEPLOY_TX, "0x2", _URI_TX);
        string memory addr = vm.toString(address(pov));
        string memory adminText = vm.toString(c.admin);
        string memory minterText = vm.toString(c.minter);
        string memory zero = "0x0000000000000000000000000000000000000000";

        _expectBroadcastProblem(_mutate(json, '"chain":31337,', ""), "chain does not match the RPC chain id");

        string memory tx0Hash = string.concat('{"hash":"', _DEPLOY_TX, '"');
        _expectBroadcastProblem(
            _mutate(
                json,
                string.concat('"hash":"', _DEPLOY_TX, '","transactionType":"CREATE"'),
                string.concat('"hash":"', _DEPLOY_TX, '","transactionType":"CALL"')
            ),
            "transactions[0] is not a deployment"
        );
        _expectBroadcastProblem(
            _mutate(json, string.concat(tx0Hash, ',"transactionType":"CREATE",'), string.concat(tx0Hash, ",")),
            "transactions[0] is not a deployment"
        );
        _expectBroadcastProblem(
            _mutate(
                json,
                '"transactionType":"CREATE","contractName":"ProofOfVisit"',
                '"transactionType":"CREATE","contractName":"Other"'
            ),
            "transactions[0] did not deploy ProofOfVisit"
        );
        _expectBroadcastProblem(
            _mutate(json, '"transactionType":"CREATE","contractName":"ProofOfVisit",', '"transactionType":"CREATE",'),
            "transactions[0] did not deploy ProofOfVisit"
        );
        string memory tx0Address = string.concat('"contractName":"ProofOfVisit","contractAddress":"', addr, '"');
        _expectBroadcastProblem(
            _mutate(json, tx0Address, string.concat('"contractName":"ProofOfVisit","contractAddress":"', zero, '"')),
            "transactions[0] has no contract address"
        );
        _expectBroadcastProblem(
            _mutate(json, tx0Address, '"contractName":"ProofOfVisit","contractAddress":"0x00"'),
            "transactions[0] has no contract address"
        );
        _expectBroadcastProblem(
            _mutate(
                json,
                string.concat('"contractName":"ProofOfVisit","contractAddress":"', addr, '",'),
                '"contractName":"ProofOfVisit",'
            ),
            "transactions[0] has no contract address"
        );
        _expectBroadcastProblem(_mutate(json, string.concat(tx0Hash, ","), "{"), "transactions[0] has no hash");

        string memory tx0Args = string.concat('"arguments":["', adminText, '","', minterText, '"]');
        _expectBroadcastProblem(
            _mutate(json, tx0Args, string.concat('"arguments":["', zero, '","', minterText, '"]')),
            "transactions[0] has no admin argument"
        );
        _expectBroadcastProblem(
            _mutate(json, tx0Args, string.concat('"arguments":["not-an-address","', minterText, '"]')),
            "transactions[0] has no admin argument"
        );
        _expectBroadcastProblem(
            _mutate(json, tx0Args, string.concat('"arguments":["', adminText, '","', zero, '"]')),
            "transactions[0] has no minter argument"
        );
        _expectBroadcastProblem(
            _mutate(json, tx0Args, string.concat('"arguments":["', adminText, '"]')),
            "transactions[0] has no minter argument"
        );

        string memory receipt0Hash = string.concat('"transactionHash":"', _DEPLOY_TX, '"');
        _expectBroadcastProblem(
            _mutate(json, receipt0Hash, string.concat('"transactionHash":"', zero, '"')),
            "receipts[0] does not match transactions[0]"
        );
        string memory receipt0Address =
            string.concat('"transactionHash":"', _DEPLOY_TX, '","contractAddress":"', addr, '"');
        _expectBroadcastProblem(
            _mutate(
                json,
                receipt0Address,
                string.concat('"transactionHash":"', _DEPLOY_TX, '","contractAddress":"', zero, '"')
            ),
            "receipts[0] does not match transactions[0]"
        );
        _expectBroadcastProblem(
            _mutate(
                json,
                string.concat(receipt0Hash, ',"contractAddress":"', addr, '"'),
                string.concat('"contractAddress":"', addr, '"')
            ),
            "receipts[0] does not match transactions[0]"
        );
        _expectBroadcastProblem(
            _mutate(json, string.concat('"blockNumber":"0x2",', receipt0Hash), receipt0Hash),
            "the deployment receipt has no block number"
        );
        _expectBroadcastProblem(
            _mutate(json, '"blockNumber":"0x2"', '"blockNumber":"2"'), "the deployment receipt has no block number"
        );
        _expectBroadcastProblem(
            _mutate(json, '"blockNumber":"0x2"', '"blockNumber":"0xzz"'), "the deployment receipt has no block number"
        );
        _expectBroadcastProblem(
            _mutate(json, '"blockNumber":"0x2"', '"blockNumber":"0x0"'), "the deployment receipt has no block number"
        );
        _expectBroadcastProblem(
            _mutate(json, '"blockNumber":"0x2"', '"blockNumber":2'), "the deployment receipt has no block number"
        );

        string memory tx1Hash = string.concat('{"hash":"', _URI_TX, '"');
        _expectBroadcastProblem(
            _mutate(
                json,
                string.concat('"hash":"', _URI_TX, '","transactionType":"CALL"'),
                string.concat('"hash":"', _URI_TX, '","transactionType":"CREATE"')
            ),
            "transactions[1] is not a call"
        );
        _expectBroadcastProblem(
            _mutate(json, string.concat(tx1Hash, ',"transactionType":"CALL",'), string.concat(tx1Hash, ",")),
            "transactions[1] is not a call"
        );
        _expectBroadcastProblem(
            _mutate(
                json,
                '"transactionType":"CALL","contractName":"ProofOfVisit"',
                '"transactionType":"CALL","contractName":"Other"'
            ),
            "transactions[1] did not call ProofOfVisit"
        );
        _expectBroadcastProblem(
            _mutate(json, '"transactionType":"CALL","contractName":"ProofOfVisit",', '"transactionType":"CALL",'),
            "transactions[1] did not call ProofOfVisit"
        );
        _expectBroadcastProblem(
            _mutate(json, '"function":"setTokenURI(string)"', '"function":"grantRole(bytes32,address)"'),
            "transactions[1] is not the setTokenURI call"
        );
        _expectBroadcastProblem(
            _mutate(
                json,
                '"contractName":"ProofOfVisit","function":"setTokenURI(string)",',
                '"contractName":"ProofOfVisit",'
            ),
            "transactions[1] is not the setTokenURI call"
        );
        _expectBroadcastProblem(
            _mutate(
                json,
                string.concat('"function":"setTokenURI(string)","contractAddress":"', addr, '"'),
                '"function":"setTokenURI(string)"'
            ),
            "transactions[1] did not call the deployed contract"
        );
        _expectBroadcastProblem(_mutate(json, string.concat(tx1Hash, ","), "{"), "transactions[1] has no hash");
        string memory tx1Args = string.concat('"arguments":["', _URI, '"]');
        _expectBroadcastProblem(_mutate(json, tx1Args, '"arguments":[""]'), "transactions[1] has no token URI argument");
        _expectBroadcastProblem(_mutate(json, tx1Args, '"arguments":[]'), "transactions[1] has no token URI argument");
        _expectBroadcastProblem(
            _mutate(
                json, string.concat(',{"status":"0x1","transactionHash":"', _URI_TX, '"}]}'), ',{"status":"0x1"}]}'
            ),
            "receipts[1] does not match transactions[1]"
        );
    }

    function test_finalizeRefusesAMalformedBroadcastFile() public {
        _group = "malformed-broadcast";
        Deploy.Config memory c = _config();
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        _expectBroadcastProblem(string.concat(json, '"'), "chain does not match the RPC chain id");
    }

    function test_finalizeRefusesAContractWhoseCapWasOpenedBeforeRecording() public {
        // The record must describe a fresh deployment: a cap already opened
        // between the broadcast and the rerun means the contract on-chain is
        // no longer the state the record claims.
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("opened-cap");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit pov = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(pov, c, _DEPLOY_TX, "0x2", _URI_TX));
        vm.prank(c.admin);
        pov.setDailyCap(10);

        // Like every fresh-state check, the refusal comes from
        // `ScriptInputs.check`.
        vm.expectRevert(
            abi.encodeWithSelector(
                ScriptInputs.OperationCheckFailed.selector, "the daily cap is not the fresh deployment's 0"
            )
        );
        _script._run(c, deploymentFile, broadcastFile);

        _cleanup(dir);
    }

    function test_anUnusableBroadcastDeploysAgainOnlyWhenForced() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("unusable");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit pov = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        string memory json = _deployedBroadcastJson(c, _DEPLOY_TX, "0x2", _URI_TX);
        vm.writeFile(broadcastFile, _mutate(json, '{"status":"0x1","blockNumber"', '{"status":"0x0","blockNumber"'));

        vm.expectRevert(
            abi.encodeWithSelector(
                Deploy.InvalidBroadcast.selector, broadcastFile, "the deployment transaction failed on-chain"
            )
        );
        _script._run(c, deploymentFile, broadcastFile);

        c.force = true;
        ProofOfVisit second = _script._run(c, deploymentFile, broadcastFile);
        assertTrue(address(second) != address(pov), "force deploys past the failed broadcast");

        _cleanup(dir);
    }

    // ------------------------------------------------------------------
    // Step 2 refusals: the environment no longer matches the deployment
    // ------------------------------------------------------------------

    function test_finalizeRefusesWhenTheInputsChangedSinceTheDeployment() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("changed");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit pov = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(pov, c, _DEPLOY_TX, "0x2", _URI_TX));

        Deploy.Config memory changed = _config();
        changed.admin = makeAddr("moved-admin");
        vm.expectRevert(
            abi.encodeWithSelector(
                Deploy.InputChangedAtDeployment.selector, "POV_ADMIN", vm.toString(c.admin), vm.toString(changed.admin)
            )
        );
        _script._run(changed, deploymentFile, broadcastFile);

        changed = _config();
        changed.minter = makeAddr("moved-minter");
        vm.expectRevert(
            abi.encodeWithSelector(
                Deploy.InputChangedAtDeployment.selector,
                "POV_MINTER",
                vm.toString(c.minter),
                vm.toString(changed.minter)
            )
        );
        _script._run(changed, deploymentFile, broadcastFile);

        changed = _config();
        changed.tokenUri = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdiN";
        vm.expectRevert(
            abi.encodeWithSelector(
                Deploy.InputChangedAtDeployment.selector, "POV_TOKEN_URI", c.tokenUri, changed.tokenUri
            )
        );
        _script._run(changed, deploymentFile, broadcastFile);

        _cleanup(dir);
    }

    function test_finalizeRefusesACommitMismatch() public {
        Deploy.Config memory c = _config();
        string memory dir = _freshDir("commit");
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);

        ProofOfVisit pov = _script._run(c, deploymentFile, _missingBroadcastFile(dir));
        vm.writeFile(broadcastFile, _broadcastJson(pov, c, _DEPLOY_TX, "0x2", _URI_TX));

        Deploy.Config memory moved = _config();
        moved.gitCommit = "deadbe0000000000000000000000000000000002";
        vm.expectRevert(abi.encodeWithSelector(Deploy.CommitMismatch.selector, "a11ce00", moved.gitCommit));
        _script._run(moved, deploymentFile, broadcastFile);

        _cleanup(dir);
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    function _config() internal returns (Deploy.Config memory c) {
        c = Deploy.Config({
            chainId: block.chainid,
            admin: _SIGNER,
            minter: makeAddr("minter"),
            tokenUri: _URI,
            chainName: "Test Chain",
            force: false,
            gitCommit: _COMMIT
        });
    }

    /// @dev The receipts of a deployment already simulated by `_run`, in the
    /// shape forge writes to `run-latest.json` after `--broadcast`.
    function _broadcastJson(
        ProofOfVisit pov,
        Deploy.Config memory c,
        string memory deployTx,
        string memory deployBlock,
        string memory uriTx
    ) internal pure returns (string memory) {
        return string.concat(
            '{"chain":',
            vm.toString(c.chainId),
            ',"commit":"a11ce00",',
            '"transactions":[{"hash":"',
            deployTx,
            '","transactionType":"CREATE","contractName":"ProofOfVisit","contractAddress":"',
            vm.toString(address(pov)),
            '","arguments":["',
            vm.toString(c.admin),
            '","',
            vm.toString(c.minter),
            '"]},{"hash":"',
            uriTx,
            '","transactionType":"CALL","contractName":"ProofOfVisit","function":"setTokenURI(string)","contractAddress":"',
            vm.toString(address(pov)),
            '","arguments":["',
            c.tokenUri,
            '"]}],',
            '"receipts":[',
            _deploymentReceipt(address(pov), deployTx, deployBlock),
            ',{"status":"0x1","transactionHash":"',
            uriTx,
            '"}]}'
        );
    }

    function _deploymentReceipt(address contractAddress, string memory deployTx, string memory deployBlock)
        internal
        pure
        returns (string memory)
    {
        return string.concat(
            '{"status":"0x1","blockNumber":"',
            deployBlock,
            '","transactionHash":"',
            deployTx,
            '","contractAddress":"',
            vm.toString(contractAddress),
            '"}'
        );
    }

    /// @dev Deploys through the script first, so the broadcast fixture
    /// describes a contract that really exists with the deployed state.
    function _deployedBroadcastJson(
        Deploy.Config memory c,
        string memory deployTx,
        string memory deployBlock,
        string memory uriTx
    ) internal returns (string memory) {
        string memory dir = _freshDir(string.concat("deployed-", _group, "-", vm.toString(_case)));
        ProofOfVisit pov = _script._run(c, _deploymentFile(dir), _missingBroadcastFile(dir));
        _cleanup(dir);
        return _broadcastJson(pov, c, deployTx, deployBlock, uriTx);
    }

    /// @dev Runs the finalize step against a broadcast that must be refused
    /// with exactly `problem`.
    function _expectBroadcastProblem(string memory json, string memory problem) internal {
        _case++;
        string memory dir = _freshDir(string.concat("bad-", _group, "-", vm.toString(_case)));
        string memory deploymentFile = _deploymentFile(dir);
        string memory broadcastFile = _broadcastFile(dir);
        vm.writeFile(broadcastFile, json);

        Deploy.Config memory c = _config();
        vm.expectRevert(abi.encodeWithSelector(Deploy.InvalidBroadcast.selector, broadcastFile, problem));
        _script._run(c, deploymentFile, broadcastFile);

        _cleanup(dir);
    }

    function _deploymentFile(string memory dir) internal pure returns (string memory) {
        return string.concat(dir, "/31337.json");
    }

    function _broadcastFile(string memory dir) internal pure returns (string memory) {
        return string.concat(dir, "/run-latest.json");
    }

    /// @dev A path that does not exist: no broadcast has been recorded.
    function _missingBroadcastFile(string memory dir) internal pure returns (string memory) {
        return string.concat(dir, "/no-broadcast.json");
    }

    function _freshDir(string memory name) internal returns (string memory dir) {
        dir = string.concat("test/.tmp/deploy-", name);
        if (vm.exists(dir)) vm.removeDir(dir, true);
        vm.createDir(dir, true);
    }

    function _cleanup(string memory dir) internal {
        if (vm.exists(dir)) vm.removeDir(dir, true);
    }

    function _solc() internal view returns (string memory) {
        return vm.parseTomlString(vm.readFile("foundry.toml"), ".profile.default.solc");
    }

    /// @dev External so `vm.expectRevert` sees the revert in a nested call.
    function parseDeploymentFile(string memory file) external view {
        Deployments.parseFile(vm, file);
    }

    function _evmVersion() internal view returns (string memory) {
        return vm.parseTomlString(vm.readFile("foundry.toml"), ".profile.default.evm_version");
    }

    /// @dev `vm.replace` returns its input unchanged when `from` is absent, so
    /// require the mutation to have happened instead of silently testing the
    /// valid broadcast.
    function _mutate(string memory value, string memory from, string memory to) internal pure returns (string memory) {
        string memory out = vm.replace(value, from, to);
        require(keccak256(bytes(out)) != keccak256(bytes(value)), "test mutation did not apply");
        return out;
    }
}
