// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../AmaanatRegistry.sol";
import "../AmaanatReliefEscrow.sol";

interface Vm {
    function prank(address) external;
    function warp(uint256) external;
    function deal(address, uint256) external;
    function addr(uint256) external returns (address);
    function sign(uint256, bytes32) external returns (uint8, bytes32, bytes32);
    function expectRevert() external;
    function expectRevert(bytes4) external;
}

contract ReentrancyAttacker {
    AmaanatReliefEscrow public target;
    uint256 public attempts;
    bool public reentrantSucceeded;

    function setTarget(AmaanatReliefEscrow _target) external {
        target = _target;
    }

    function attack() external {
        attempts = 0;
        reentrantSucceeded = false;
        target.claimPayout();
    }

    receive() external payable {
        if (attempts == 0) {
            attempts += 1;
            (bool ok, ) = address(target).call(abi.encodeWithSignature("claimPayout()"));
            reentrantSucceeded = ok;
        }
    }
}

contract AmaanatContractSecurityTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    address admin = address(0xA11CE);
    address newAdmin = address(0xA11CF);
    address publisher = address(0xB0B);
    address attacker = address(0xBAD);
    address owner = address(0x1111);
    address newOwner = address(0x2222);
    address g1 = address(0x3001);
    address g2 = address(0x3002);
    address g3 = address(0x3003);

    uint256 oracleKey1 = 0xA1;
    uint256 oracleKey2 = 0xA2;
    uint256 oracleKey3 = 0xA3;
    address oracle1;
    address oracle2;
    address oracle3;

    address donor1 = address(0xD001);
    address ben1 = address(0xE001);
    address ben2 = address(0xE002);

    function setUp() public {
        oracle1 = vm.addr(oracleKey1);
        oracle2 = vm.addr(oracleKey2);
        oracle3 = vm.addr(oracleKey3);
        vm.deal(donor1, 20 ether);
    }

    function testMerkleV2DomainSeparation() public {
        AmaanatRegistry reg = new AmaanatRegistry(admin, 7 days);
        bytes32 c0 = sha256("amaanat-vector-0");
        bytes32 c1 = sha256("amaanat-vector-1");
        bytes32 c2 = sha256("amaanat-vector-2");

        bytes32 l0 = sha256(abi.encodePacked(bytes1(0x00), c0));
        bytes32 l1 = sha256(abi.encodePacked(bytes1(0x00), c1));
        bytes32 l2 = sha256(abi.encodePacked(bytes1(0x00), c2));
        bytes32 n01 = sha256(abi.encodePacked(bytes1(0x01), l0, l1));
        bytes32 root = sha256(abi.encodePacked(bytes1(0x01), n01, l2));

        vm.prank(admin);
        reg.anchorCheckpoint(root, 3);

        bytes32[] memory siblings = new bytes32[](1);
        bool[] memory isLeft = new bool[](1);
        siblings[0] = n01;
        isLeft[0] = true;
        assert(reg.verifyInclusion(0, c2, siblings, isLeft));

        // Second-preimage: internal node presented as leaf must fail
        bytes32[] memory badSib = new bytes32[](1);
        bool[] memory badLeft = new bool[](1);
        badSib[0] = l2;
        badLeft[0] = false;
        assert(!reg.verifyInclusion(0, n01, badSib, badLeft));
    }

    function testRegistryFrontRunningTimelockSupersedeAndTwoStepAdmin() public {
        AmaanatRegistry reg = new AmaanatRegistry(admin, 7 days);
        address[] memory gs = new address[](3);
        gs[0] = g1;
        gs[1] = g2;
        gs[2] = g3;

        bytes32 commitment = sha256("public-commitment");
        bytes32 tag = sha256("LAND");

        // Attacker front-runs commitment, victim can still seal with own owner-bound recordId
        vm.prank(attacker);
        reg.sealRecord(commitment, tag, gs, 2);

        vm.prank(owner);
        bytes32 victimId = reg.sealRecord(commitment, tag, gs, 2);

        // Pause does NOT block guardian recovery
        vm.prank(admin);
        reg.setPaused(true);

        vm.prank(g1);
        reg.approveRecovery(victimId, newOwner);
        vm.prank(g2);
        reg.approveRecovery(victimId, newOwner);

        // Immediate executeRecovery must revert (timelock active)
        vm.expectRevert(AmaanatRegistry.RecoveryTimelockActive.selector);
        reg.executeRecovery(victimId);

        // Owner cancels during timelock
        vm.prank(owner);
        reg.cancelRecovery(victimId);

        // Re-approve, warp past timelock, execute
        vm.prank(g1);
        reg.approveRecovery(victimId, newOwner);
        vm.prank(g2);
        reg.approveRecovery(victimId, newOwner);
        vm.warp(block.timestamp + 2 days + 1);
        reg.executeRecovery(victimId);

        (, , address curOwner, , , ) = reg.records(victimId);
        assert(curOwner == newOwner);

        // Atomic supersedeRecord registers new commitment
        vm.prank(admin);
        reg.setPaused(false);
        // sha256 is a precompile call, so compute it before the prank
        bytes32 nextCommitment = sha256("new-v2-commitment");
        vm.prank(newOwner);
        bytes32 newId = reg.supersedeRecord(victimId, nextCommitment);
        (, , address newRecOwner, uint64 newSealedAt, , bool newRevoked) = reg.records(newId);
        assert(newRecOwner == newOwner && newSealedAt > 0 && !newRevoked);

        // Two-step admin transfer
        vm.prank(admin);
        reg.proposeAdmin(newAdmin);
        vm.prank(attacker);
        vm.expectRevert(AmaanatRegistry.NotPendingAdmin.selector);
        reg.acceptAdmin();
        vm.prank(newAdmin);
        reg.acceptAdmin();
        assert(reg.admin() == newAdmin);
    }

    function testApprovedRecoveryExpiresAndCanBeReplaced() public {
        uint64 ttl = 7 days;
        AmaanatRegistry reg = new AmaanatRegistry(admin, ttl);
        address[] memory gs = new address[](3);
        gs[0] = g1;
        gs[1] = g2;
        gs[2] = g3;

        vm.prank(owner);
        bytes32 recordId = reg.sealRecord(sha256("expiry-test"), sha256("DEED"), gs, 2);

        // Guardians accidentally approve attacker and reach quorum
        vm.prank(g1);
        reg.approveRecovery(recordId, attacker);
        vm.prank(g2);
        reg.approveRecovery(recordId, attacker);

        (, uint64 expiresAt, uint64 readyAt, , ) = reg.getRecoveryStatus(recordId, 0);
        assert(expiresAt == readyAt + ttl);

        // After timelock but before expiry, expireStaleRecovery must revert
        vm.warp(readyAt + 1);
        vm.expectRevert(AmaanatRegistry.RecoveryNotExpired.selector);
        reg.expireStaleRecovery(recordId);

        // After expiry, executeRecovery reverts with RecoveryExpired
        vm.warp(expiresAt + 1);
        vm.expectRevert(AmaanatRegistry.RecoveryExpired.selector);
        reg.executeRecovery(recordId);

        // Guardians can submit a fresh approval for the corrected owner (auto-advances nonce)
        vm.prank(g1);
        reg.approveRecovery(recordId, newOwner);
        vm.prank(g2);
        reg.approveRecovery(recordId, newOwner);
        vm.warp(block.timestamp + 2 days + 1);
        reg.executeRecovery(recordId);

        (, , address curOwner, , , ) = reg.records(recordId);
        assert(curOwner == newOwner);
    }

    function testEscrowPerSignerReplayReentrancyPauseAndSweep() public {
        ReentrancyAttacker evil = new ReentrancyAttacker();

        address[] memory oracles = new address[](3);
        oracles[0] = oracle1;
        oracles[1] = oracle2;
        oracles[2] = oracle3;

        address[] memory bens = new address[](3);
        bens[0] = address(evil);
        bens[1] = ben1;
        bens[2] = ben2;

        uint64 expiry = uint64(block.timestamp + 14 days);
        AmaanatReliefEscrow escrow = new AmaanatReliefEscrow(
            admin,
            200,
            2,
            1 ether,
            expiry,
            1,
            oracles,
            bens
        );
        evil.setTarget(escrow);

        vm.prank(donor1);
        (bool funded, ) = address(escrow).call{value: 3 ether + 2}("");
        assert(funded);

        uint64 deadline = uint64(block.timestamp + 1 hours);
        bytes32 digest = escrow.getAttestationDigest(250, deadline);
        bytes32 ethSigned = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", digest));

        (uint8 v1, bytes32 r1, bytes32 s1) = vm.sign(oracleKey1, ethSigned);
        bytes memory sig1 = abi.encodePacked(r1, s1, v1);

        (uint8 v2, bytes32 r2, bytes32 s2) = vm.sign(oracleKey2, ethSigned);
        bytes memory sig2 = abi.encodePacked(r2, s2, v2);

        // Oracle 1 signed attestation succeeds
        escrow.submitSignedAttestation(250, deadline, sig1);

        // Same oracle replay reverts
        vm.expectRevert(AmaanatReliefEscrow.AttestationReplayed.selector);
        escrow.submitSignedAttestation(250, deadline, sig1);

        // Oracle 2 signing IDENTICAL (250, deadline) reaches quorum!
        escrow.submitSignedAttestation(250, deadline, sig2);
        assert(escrow.disasterTriggered());

        // Admin pause cannot freeze claims
        vm.prank(admin);
        escrow.setPaused(true);

        // Real malicious reentrancy receiver gets single payout, nested claim reverts
        evil.attack();
        assert(!evil.reentrantSucceeded());
        assert(address(evil).balance == 1 ether);

        // Warp past claimDeadline -> donor sweeps remaining balance + dust
        vm.warp(block.timestamp + 30 days + 1);
        uint256 beforeBal = donor1.balance;
        vm.prank(donor1);
        escrow.refundUnclaimedAfterClaimDeadline();
        assert(donor1.balance > beforeBal);
    }
}

