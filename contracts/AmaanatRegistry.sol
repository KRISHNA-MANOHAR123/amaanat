// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title AmaanatRegistry (v2 — Security Remediated Prototype, Unaudited)
 * @notice Zero-personal-data witness ledger storing salted SHA-256 commitments,
 *         domain-separated Merkle v2 root checkpoints, and timelocked guardian recovery.
 *
 * Design decisions (AMA-03 & AMA-06):
 * - Merkle v2 (`docs/MERKLE_SPEC.md`):
 *   - Leaf: `sha256(abi.encodePacked(bytes1(0x00), commitment))`
 *   - Node: `sha256(abi.encodePacked(bytes1(0x01), left, right))`
 * - Front-running protection: records are keyed by `recordId = keccak256(abi.encodePacked(owner, commitment))`
 *   so an observer of a public commitment cannot front-run and steal ownership.
 * - Recovery timelock & expiry: reaching guardian threshold sets
 *   `readyAt = block.timestamp + RECOVERY_TIMELOCK` and `expiresAt = readyAt + recoveryTtl`
 *   instead of executing immediately, giving the owner an enforceable `cancelRecovery` window
 *   before `executeRecovery` can transfer ownership, and ensuring an approved recovery cannot
 *   remain executable forever or block guardians from superseding a wrong address.
 * - Atomic `supersedeRecord`: revokes `oldRecordId` and registers `newRecordId` in one transaction,
 *   preserving the owner and guardian configuration.
 * - Two-step admin transfer: `proposeAdmin` -> `acceptAdmin`.
 * - Pause scope: `setPaused(true)` pauses ONLY new `sealRecord`, `anchorCheckpoint`/`anchorMerkleRoot`,
 *   and `supersedeRecord`. Guardian recovery (`approveRecovery`, `executeRecovery`, `cancelRecovery`,
 *   `expireStaleRecovery`) intentionally remains available during pause so families are never locked out.
 *
 * NOTE: Testnet prototype only. Independent third-party smart contract audit is
 * required before production use.
 */
contract AmaanatRegistry {
    uint8 public constant MERKLE_SPEC_VERSION = 2;
    uint64 public constant DEFAULT_RECOVERY_TTL = 7 days;
    uint64 public constant RECOVERY_TIMELOCK = 2 days;

    struct Record {
        bytes32 commitment;
        bytes32 categoryTag;
        address owner;
        uint64 sealedAt;
        uint8 guardianThreshold;
        bool revoked;
    }

    struct Checkpoint {
        bytes32 root;
        address publisher;
        uint64 anchoredAt;
        uint32 leafCount;
    }

    struct RecoveryRequest {
        address proposedOwner;
        uint64 expiresAt;
        uint64 readyAt;
        uint8 approvals;
        bool executed;
    }

    uint64 public immutable recoveryTtl;

    // Votes are counted per candidate, so one guardian cannot block the others
    mapping(bytes32 => mapping(uint256 => mapping(address => uint8))) private _candidateVotes;
    mapping(bytes32 => mapping(uint256 => mapping(address => mapping(address => bool)))) private _hasApproved;

    address public admin;
    address public pendingAdmin;
    bool public paused;
    mapping(address => bool) public isRootPublisher;

    bytes32[] public merkleRoots;
    Checkpoint[] public checkpoints;
    mapping(bytes32 => bool) public rootAnchored;
    mapping(bytes32 => uint256) public rootEpoch;

    // Keyed by owner-bound recordId = keccak256(abi.encodePacked(initialOwner, commitment))
    mapping(bytes32 => Record) public records;
    mapping(bytes32 => address[]) public guardiansOf;
    mapping(bytes32 => mapping(address => bool)) public isGuardianOf;
    mapping(bytes32 => uint256) public recoveryNonce;
    mapping(bytes32 => mapping(uint256 => RecoveryRequest)) private _recoveries;

    event AdminProposed(address indexed currentAdmin, address indexed proposedAdmin);
    event AdminTransferred(address indexed previousAdmin, address indexed newAdmin);
    event RootPublisherUpdated(address indexed publisher, bool authorized);
    event PausedStateChanged(bool paused, address indexed account);
    event RecordSealed(
        bytes32 indexed recordId,
        bytes32 indexed commitment,
        bytes32 indexed categoryTag,
        address owner,
        uint64 sealedAt
    );
    event MerkleRootAnchored(
        uint256 indexed epoch,
        bytes32 indexed root,
        address indexed publisher,
        uint32 leafCount,
        uint256 timestamp
    );
    event RecordSuperseded(
        bytes32 indexed oldRecordId,
        bytes32 indexed newRecordId,
        bytes32 newCommitment
    );
    event RecoveryApproved(
        bytes32 indexed recordId,
        uint256 indexed nonce,
        address indexed guardian,
        address proposedOwner,
        uint64 expiresAt
    );
    event RecoveryThresholdReached(
        bytes32 indexed recordId,
        uint256 indexed nonce,
        address indexed proposedOwner,
        uint64 readyAt
    );
    event RecoveryCancelled(bytes32 indexed recordId, uint256 indexed nonce);
    event RecoveryExpiredReset(
        bytes32 indexed recordId,
        uint256 indexed expiredNonce,
        uint256 newNonce
    );
    event OwnershipRecovered(
        bytes32 indexed recordId,
        uint256 indexed nonce,
        address indexed newOwner
    );

    error NotAdmin();
    error NotPendingAdmin();
    error NotRootPublisher();
    error ContractPaused();
    error ZeroAddress();
    error InvalidCommitment();
    error InvalidMerkleRoot();
    error DuplicateMerkleRoot();
    error InvalidLeafCount();
    error AlreadySealed();
    error RecordNotFound();
    error RecordAlreadyRevoked();
    error NotOwner();
    error InvalidGuardianConfig();
    error DuplicateGuardian();
    error NotGuardian();
    error AlreadyApproved();
    error AlreadyExecuted();
    error RecoveryNotReady();
    error RecoveryTimelockActive();
    error RecoveryExpired();
    error RecoveryNotExpired();
    error ConflictingProposedOwner();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    modifier onlyRootPublisher() {
        if (!isRootPublisher[msg.sender]) revert NotRootPublisher();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert ContractPaused();
        _;
    }

    constructor(address initialAdmin, uint64 _recoveryTtl) {
        if (initialAdmin == address(0)) revert ZeroAddress();
        admin = initialAdmin;
        isRootPublisher[initialAdmin] = true;
        recoveryTtl = _recoveryTtl == 0 ? DEFAULT_RECOVERY_TTL : _recoveryTtl;
        emit AdminTransferred(address(0), initialAdmin);
        emit RootPublisherUpdated(initialAdmin, true);
    }

    function proposeAdmin(address newAdmin) external onlyAdmin {
        if (newAdmin == address(0)) revert ZeroAddress();
        pendingAdmin = newAdmin;
        emit AdminProposed(admin, newAdmin);
    }

    function acceptAdmin() external {
        if (msg.sender != pendingAdmin) revert NotPendingAdmin();
        address prev = admin;
        admin = pendingAdmin;
        pendingAdmin = address(0);
        isRootPublisher[prev] = false;
        emit RootPublisherUpdated(prev, false);
        isRootPublisher[admin] = true;
        emit RootPublisherUpdated(admin, true);
        emit AdminTransferred(prev, admin);
    }

    function setRootPublisher(address publisher, bool authorized) external onlyAdmin {
        if (publisher == address(0)) revert ZeroAddress();
        isRootPublisher[publisher] = authorized;
        emit RootPublisherUpdated(publisher, authorized);
    }

    function setPaused(bool _paused) external onlyAdmin {
        paused = _paused;
        emit PausedStateChanged(_paused, msg.sender);
    }

    function computeRecordId(address initialOwner, bytes32 commitment) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(initialOwner, commitment));
    }

    /**
     * @notice AMA-06(a): Binds record key to `msg.sender` so observers of public
     *         commitments cannot front-run and steal record ownership.
     */
    function sealRecord(
        bytes32 commitment,
        bytes32 categoryTag,
        address[] calldata guardians,
        uint8 threshold
    ) external whenNotPaused returns (bytes32 recordId) {
        if (commitment == bytes32(0)) revert InvalidCommitment();
        recordId = computeRecordId(msg.sender, commitment);
        if (records[recordId].sealedAt != 0) revert AlreadySealed();
        if (guardians.length < threshold || threshold == 0 || guardians.length > 5) {
            revert InvalidGuardianConfig();
        }

        for (uint256 i = 0; i < guardians.length; i++) {
            address g = guardians[i];
            if (g == address(0)) revert ZeroAddress();
            if (isGuardianOf[recordId][g]) revert DuplicateGuardian();
            isGuardianOf[recordId][g] = true;
            guardiansOf[recordId].push(g);
        }

        records[recordId] = Record({
            commitment: commitment,
            categoryTag: categoryTag,
            owner: msg.sender,
            sealedAt: uint64(block.timestamp),
            guardianThreshold: threshold,
            revoked: false
        });

        emit RecordSealed(recordId, commitment, categoryTag, msg.sender, uint64(block.timestamp));
    }

    function anchorMerkleRoot(bytes32 root) external onlyRootPublisher whenNotPaused {
        _anchorCheckpoint(root, 0, true);
    }

    function anchorCheckpoint(
        bytes32 root,
        uint32 leafCount
    ) external onlyRootPublisher whenNotPaused {
        _anchorCheckpoint(root, leafCount, false);
    }

    function _anchorCheckpoint(bytes32 root, uint32 leafCount, bool allowZeroLeaves) internal {
        if (root == bytes32(0)) revert InvalidMerkleRoot();
        if (rootAnchored[root]) revert DuplicateMerkleRoot();
        if (!allowZeroLeaves && leafCount == 0) revert InvalidLeafCount();

        uint256 epoch = merkleRoots.length;
        merkleRoots.push(root);
        checkpoints.push(
            Checkpoint({
                root: root,
                publisher: msg.sender,
                anchoredAt: uint64(block.timestamp),
                leafCount: leafCount
            })
        );
        rootAnchored[root] = true;
        rootEpoch[root] = epoch;

        emit MerkleRootAnchored(epoch, root, msg.sender, leafCount, block.timestamp);
    }

    /**
     * @notice AMA-03: Domain-separated Merkle v2 inclusion verifier (`docs/MERKLE_SPEC.md`):
     *         Leaf = sha256(0x00 || commitment), Node = sha256(0x01 || left || right).
     */
    function verifyInclusion(
        uint256 epoch,
        bytes32 leaf,
        bytes32[] calldata siblings,
        bool[] calldata isLeftSibling
    ) external view returns (bool) {
        if (epoch >= merkleRoots.length) return false;
        if (leaf == bytes32(0)) return false;
        if (siblings.length != isLeftSibling.length) return false;
        if (siblings.length > 64) return false;

        bytes32 computed = sha256(abi.encodePacked(bytes1(0x00), leaf));
        for (uint256 i = 0; i < siblings.length; i++) {
            if (isLeftSibling[i]) {
                computed = sha256(abi.encodePacked(bytes1(0x01), siblings[i], computed));
            } else {
                computed = sha256(abi.encodePacked(bytes1(0x01), computed, siblings[i]));
            }
        }
        return computed == merkleRoots[epoch];
    }

    /**
     * @notice AMA-06(b) & (e): Guardian recovery approval. Intentionally NOT paused
     *         during emergency pause. Reaching threshold queues a timelock instead of
     *         executing immediately so the owner can cancel unauthorized attempts.
     */
    function approveRecovery(
        bytes32 recordId,
        address proposedOwner
    ) external {
        if (proposedOwner == address(0)) revert ZeroAddress();
        Record storage rec = records[recordId];
        if (rec.sealedAt == 0) revert RecordNotFound();
        if (rec.revoked) revert RecordAlreadyRevoked();
        if (!isGuardianOf[recordId][msg.sender]) revert NotGuardian();

        uint256 nonce = recoveryNonce[recordId];
        RecoveryRequest storage req = _recoveries[recordId][nonce];
        if (req.executed) revert AlreadyExecuted();

        if (req.expiresAt != 0 && block.timestamp > req.expiresAt) {
            uint256 nextNonce = nonce + 1;
            recoveryNonce[recordId] = nextNonce;
            emit RecoveryExpiredReset(recordId, nonce, nextNonce);
            nonce = nextNonce;
            req = _recoveries[recordId][nonce];
        }

        // Only a candidate that has reached quorum locks the request
        if (req.readyAt != 0 && req.proposedOwner != proposedOwner) revert ConflictingProposedOwner();
        if (req.expiresAt == 0) req.expiresAt = uint64(block.timestamp) + recoveryTtl;

        if (_hasApproved[recordId][nonce][proposedOwner][msg.sender]) revert AlreadyApproved();
        _hasApproved[recordId][nonce][proposedOwner][msg.sender] = true;
        uint8 votes = _candidateVotes[recordId][nonce][proposedOwner] + 1;
        _candidateVotes[recordId][nonce][proposedOwner] = votes;

        // Status reports the leading candidate
        if (votes > req.approvals || req.readyAt != 0) {
            req.proposedOwner = proposedOwner;
            req.approvals = votes;
        }

        emit RecoveryApproved(recordId, nonce, msg.sender, proposedOwner, req.expiresAt);

        if (votes >= rec.guardianThreshold && req.readyAt == 0) {
            req.proposedOwner = proposedOwner;
            req.approvals = votes;
            req.readyAt = uint64(block.timestamp) + RECOVERY_TIMELOCK;
            req.expiresAt = req.readyAt + recoveryTtl;
            emit RecoveryThresholdReached(recordId, nonce, proposedOwner, req.readyAt);
        }
    }

    /**
     * @notice AMA-06(b): Executes a guardian-approved recovery ONLY after the timelock
     *         period has elapsed, before `expiresAt`, and if the owner has not cancelled it.
     */
    function executeRecovery(bytes32 recordId) external {
        Record storage rec = records[recordId];
        if (rec.sealedAt == 0) revert RecordNotFound();
        if (rec.revoked) revert RecordAlreadyRevoked();

        uint256 nonce = recoveryNonce[recordId];
        RecoveryRequest storage req = _recoveries[recordId][nonce];
        if (req.executed) revert AlreadyExecuted();
        if (req.readyAt == 0 || req.approvals < rec.guardianThreshold) revert RecoveryNotReady();
        if (block.timestamp < req.readyAt) revert RecoveryTimelockActive();
        if (block.timestamp > req.expiresAt) revert RecoveryExpired();

        req.executed = true;
        rec.owner = req.proposedOwner;
        recoveryNonce[recordId] = nonce + 1;
        emit OwnershipRecovered(recordId, nonce, req.proposedOwner);
    }

    function expireStaleRecovery(bytes32 recordId) external {
        Record storage rec = records[recordId];
        if (rec.sealedAt == 0) revert RecordNotFound();
        uint256 nonce = recoveryNonce[recordId];
        RecoveryRequest storage req = _recoveries[recordId][nonce];
        if (req.executed || req.expiresAt == 0 || block.timestamp <= req.expiresAt) {
            revert RecoveryNotExpired();
        }
        uint256 nextNonce = nonce + 1;
        recoveryNonce[recordId] = nextNonce;
        emit RecoveryExpiredReset(recordId, nonce, nextNonce);
    }

    function cancelRecovery(bytes32 recordId) external {
        Record storage rec = records[recordId];
        if (rec.sealedAt == 0) revert RecordNotFound();
        if (rec.owner != msg.sender) revert NotOwner();
        uint256 nonce = recoveryNonce[recordId];
        recoveryNonce[recordId] = nonce + 1;
        emit RecoveryCancelled(recordId, nonce);
    }

    /**
     * @notice AMA-06(c): Atomically revokes `oldRecordId` and seals `newRecordId`
     *         carrying forward the owner, categoryTag, and guardian configuration.
     */
    function supersedeRecord(
        bytes32 oldRecordId,
        bytes32 newCommitment
    ) external whenNotPaused returns (bytes32 newRecordId) {
        if (newCommitment == bytes32(0)) revert InvalidCommitment();
        Record storage oldRec = records[oldRecordId];
        if (oldRec.sealedAt == 0) revert RecordNotFound();
        if (oldRec.owner != msg.sender) revert NotOwner();
        if (oldRec.revoked) revert RecordAlreadyRevoked();
        if (newCommitment == oldRec.commitment) revert InvalidCommitment();

        newRecordId = computeRecordId(msg.sender, newCommitment);
        if (records[newRecordId].sealedAt != 0) revert AlreadySealed();

        oldRec.revoked = true;

        address[] storage oldGuardians = guardiansOf[oldRecordId];
        for (uint256 i = 0; i < oldGuardians.length; i++) {
            address g = oldGuardians[i];
            isGuardianOf[newRecordId][g] = true;
            guardiansOf[newRecordId].push(g);
        }

        records[newRecordId] = Record({
            commitment: newCommitment,
            categoryTag: oldRec.categoryTag,
            owner: msg.sender,
            sealedAt: uint64(block.timestamp),
            guardianThreshold: oldRec.guardianThreshold,
            revoked: false
        });

        emit RecordSuperseded(oldRecordId, newRecordId, newCommitment);
        emit RecordSealed(
            newRecordId,
            newCommitment,
            oldRec.categoryTag,
            msg.sender,
            uint64(block.timestamp)
        );
    }

    function getCheckpoint(
        uint256 epoch
    ) external view returns (bytes32 root, address publisher, uint64 anchoredAt, uint32 leafCount) {
        Checkpoint storage cp = checkpoints[epoch];
        return (cp.root, cp.publisher, cp.anchoredAt, cp.leafCount);
    }

    function getRecoveryStatus(
        bytes32 recordId,
        uint256 nonce
    )
        external
        view
        returns (
            address proposedOwner,
            uint64 expiresAt,
            uint64 readyAt,
            uint8 approvals,
            bool executed
        )
    {
        RecoveryRequest storage req = _recoveries[recordId][nonce];
        return (req.proposedOwner, req.expiresAt, req.readyAt, req.approvals, req.executed);
    }

    function totalRoots() external view returns (uint256) {
        return merkleRoots.length;
    }
}

