// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title AmaanatReliefEscrow (v2 — Security Remediated Prototype, Unaudited)
 * @notice Parametric flood relief escrow with m-of-n authorized oracle quorum,
 *         per-signer EIP-191 attestation replay protection, O(1) trigger gas,
 *         non-pausable pull-based claims/refunds, and post-claim-deadline sweep.
 *
 * Design decisions (AMA-04 & AMA-05):
 * - Replay protection is keyed per signer (`usedAttestationDigest[signer][digest]`)
 *   so distinct authorized oracles signing identical `(rainfallMm, deadline)` values
 *   all count toward quorum while same-oracle replay reverts.
 * - `setPaused(true)` pauses ONLY new donations and oracle attestations; it NEVER
 *   blocks `claimPayout()`, `refundAfterExpiry()`, or `refundUnclaimedAfterClaimDeadline()`
 *   so an admin cannot freeze or strand user funds.
 * - `_triggerRelief()` writes a single `allocationPerFamily` scalar (O(1) storage),
 *   eliminating the O(n) loop previously paid by the final oracle.
 * - After `claimDeadline` (`triggeredAt + CLAIM_WINDOW`), unclaimed payouts and
 *   rounding dust can be reclaimed pro-rata by donors via `refundUnclaimedAfterClaimDeadline()`.
 * - Admin transfer uses two-step `proposeAdmin` / `acceptAdmin`.
 *
 * NOTE: Testnet prototype only. Independent third-party smart contract audit is
 * required before deploying with real funds.
 */
contract AmaanatReliefEscrow {
    uint64 public constant CLAIM_WINDOW = 30 days;

    address public admin;
    address public pendingAdmin;

    uint256 public immutable thresholdMm;
    uint8 public immutable requiredOracles;
    uint256 public immutable payoutPerFamily;
    uint64 public immutable expiryTimestamp;
    uint256 public immutable roundId;

    address[] public oracles;
    address[] public beneficiaries;

    mapping(address => bool) public isOracle;
    mapping(address => bool) public isBeneficiary;
    mapping(address => uint256) public latestReadingMm;
    mapping(address => bool) public hasAttestedThreshold;
    // AMA-04: Replay protection keyed per signer so distinct oracles can sign identical readings
    mapping(address => mapping(bytes32 => bool)) public usedAttestationDigest;

    mapping(address => uint256) public donorContribution;
    mapping(address => bool) public hasClaimed;

    // AMA-05(c): Single O(1) allocation scalar instead of per-beneficiary storage loop
    uint256 public allocationPerFamily;
    uint64 public claimDeadline;
    uint256 public unclaimedSweepPool;
    bool public sweepPoolSnapshotted;

    uint256 public totalDonations;
    uint256 public totalReserved;
    uint256 public totalClaimed;
    uint256 public totalRefunded;

    uint8 public attestationCount;
    bool public disasterTriggered;
    bool public paused;
    bool private _locked;

    event AdminProposed(address indexed currentAdmin, address indexed proposedAdmin);
    event AdminTransferred(address indexed previousAdmin, address indexed newAdmin);
    event DonationReceived(address indexed donor, uint256 amount, uint256 totalDonations);
    event OracleAttested(
        address indexed oracle,
        uint256 rainfallMm,
        uint64 deadline,
        uint8 currentQuorum
    );
    event ReliefTriggered(
        uint256 timestamp,
        uint8 quorumReached,
        uint256 allocationPerFamily,
        uint256 totalReserved,
        uint64 claimDeadline
    );
    event PayoutClaimed(address indexed beneficiary, uint256 amount);
    event DonorRefunded(address indexed donor, uint256 amount);
    event UnclaimedFundsSwept(address indexed donor, uint256 amount);
    event PausedStateChanged(bool paused, address indexed account);

    error NotAdmin();
    error NotPendingAdmin();
    error NotOracle();
    error NotBeneficiary();
    error ContractPaused();
    error ZeroAddress();
    error ZeroValue();
    error DuplicateOracle();
    error DuplicateBeneficiary();
    error InvalidThreshold();
    error InvalidExpiry();
    error AlreadyTriggered();
    error NotTriggered();
    error AlreadyAttested();
    error AttestationExpired();
    error AttestationReplayed();
    error InvalidSignature();
    error ThresholdNotMet();
    error InsufficientEscrowFunds();
    error NothingToClaim();
    error AlreadyClaimed();
    error ClaimWindowClosed();
    error ClaimWindowStillOpen();
    error ReentrancyBlocked();
    error NotExpired();
    error NoContribution();
    error TransferFailed();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert ContractPaused();
        _;
    }

    modifier nonReentrant() {
        if (_locked) revert ReentrancyBlocked();
        _locked = true;
        _;
        _locked = false;
    }

    constructor(
        address _admin,
        uint256 _thresholdMm,
        uint8 _requiredOracles,
        uint256 _payoutPerFamily,
        uint64 _expiryTimestamp,
        uint256 _roundId,
        address[] memory _oracles,
        address[] memory _beneficiaries
    ) {
        if (_admin == address(0)) revert ZeroAddress();
        if (_thresholdMm == 0) revert InvalidThreshold();
        if (_payoutPerFamily == 0) revert ZeroValue();
        if (_expiryTimestamp <= block.timestamp) revert InvalidExpiry();
        require(_oracles.length >= _requiredOracles && _requiredOracles > 0, "Invalid oracle set");
        require(_beneficiaries.length > 0 && _beneficiaries.length <= 500, "Invalid beneficiary list");

        admin = _admin;
        thresholdMm = _thresholdMm;
        requiredOracles = _requiredOracles;
        payoutPerFamily = _payoutPerFamily;
        expiryTimestamp = _expiryTimestamp;
        roundId = _roundId;

        for (uint256 i = 0; i < _oracles.length; i++) {
            address o = _oracles[i];
            if (o == address(0)) revert ZeroAddress();
            if (isOracle[o]) revert DuplicateOracle();
            isOracle[o] = true;
            oracles.push(o);
        }

        for (uint256 i = 0; i < _beneficiaries.length; i++) {
            address b = _beneficiaries[i];
            if (b == address(0)) revert ZeroAddress();
            if (isBeneficiary[b]) revert DuplicateBeneficiary();
            isBeneficiary[b] = true;
            beneficiaries.push(b);
        }

        emit AdminTransferred(address(0), _admin);
    }

    receive() external payable {
        if (paused) revert ContractPaused();
        if (disasterTriggered) revert AlreadyTriggered();
        if (block.timestamp >= expiryTimestamp) revert AttestationExpired();
        if (msg.value == 0) revert ZeroValue();
        donorContribution[msg.sender] += msg.value;
        totalDonations += msg.value;
        emit DonationReceived(msg.sender, msg.value, totalDonations);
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
        emit AdminTransferred(prev, admin);
    }

    /**
     * @notice Emergency pause affects ONLY new donations and oracle attestations.
     *         Beneficiary claims and donor refunds can NEVER be frozen by admin.
     */
    function setPaused(bool _paused) external onlyAdmin {
        paused = _paused;
        emit PausedStateChanged(_paused, msg.sender);
    }

    function submitRainfallReading(
        uint256 rainfallMm,
        uint64 deadline
    ) external nonReentrant whenNotPaused {
        if (!isOracle[msg.sender]) revert NotOracle();
        if (block.timestamp > deadline) revert AttestationExpired();
        _recordAttestation(msg.sender, rainfallMm, deadline);
    }

    /**
     * @notice Relayed signed attestation bound to chainId, contract address,
     *         roundId, rainfallMm, and deadline with per-signer replay protection.
     */
    function submitSignedAttestation(
        uint256 rainfallMm,
        uint64 deadline,
        bytes calldata signature
    ) external nonReentrant whenNotPaused {
        if (block.timestamp > deadline) revert AttestationExpired();
        bytes32 digest = getAttestationDigest(rainfallMm, deadline);

        address signer = _recoverEthSignedSigner(digest, signature);
        if (!isOracle[signer]) revert NotOracle();
        if (usedAttestationDigest[signer][digest]) revert AttestationReplayed();

        usedAttestationDigest[signer][digest] = true;
        _recordAttestation(signer, rainfallMm, deadline);
    }

    function _recordAttestation(address oracle, uint256 rainfallMm, uint64 deadline) internal {
        if (disasterTriggered) revert AlreadyTriggered();
        if (block.timestamp >= expiryTimestamp) revert AttestationExpired();
        if (rainfallMm < thresholdMm) revert ThresholdNotMet();
        if (hasAttestedThreshold[oracle]) revert AlreadyAttested();

        latestReadingMm[oracle] = rainfallMm;
        hasAttestedThreshold[oracle] = true;
        attestationCount += 1;

        emit OracleAttested(oracle, rainfallMm, deadline, attestationCount);

        if (attestationCount >= requiredOracles) {
            _triggerRelief();
        }
    }

    /**
     * @dev O(1) gas trigger: stores a single `allocationPerFamily` scalar instead of
     *      writing up to 500 beneficiary storage slots in one transaction.
     */
    function _triggerRelief() internal {
        uint256 balance = address(this).balance;
        if (balance == 0) revert InsufficientEscrowFunds();

        uint256 equalShare = balance / beneficiaries.length;
        uint256 allocation = equalShare > payoutPerFamily ? payoutPerFamily : equalShare;
        // Trigger is permanent, so require at least 25% of the target payout
        if (allocation == 0 || allocation < payoutPerFamily / 4) revert InsufficientEscrowFunds();

        disasterTriggered = true;
        allocationPerFamily = allocation;
        totalReserved = allocation * beneficiaries.length;
        claimDeadline = uint64(block.timestamp) + CLAIM_WINDOW;

        emit ReliefTriggered(
            block.timestamp,
            attestationCount,
            allocation,
            totalReserved,
            claimDeadline
        );
    }

    /**
     * @notice Pull-based claim. Intentionally NOT pausable so admin can never freeze
     *         triggered household payouts. Closed after `claimDeadline`.
     */
    function claimPayout() external nonReentrant {
        if (!disasterTriggered) revert NothingToClaim();
        if (block.timestamp >= claimDeadline) revert ClaimWindowClosed();
        if (!isBeneficiary[msg.sender]) revert NotBeneficiary();
        if (hasClaimed[msg.sender]) revert AlreadyClaimed();

        uint256 amount = allocationPerFamily;
        if (amount == 0) revert NothingToClaim();

        hasClaimed[msg.sender] = true;
        totalClaimed += amount;

        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit PayoutClaimed(msg.sender, amount);
    }

    /**
     * @notice Donors may reclaim full contributions after expiry if relief was never triggered.
     *         Intentionally NOT pausable so admin can never freeze donor refunds.
     */
    function refundAfterExpiry() external nonReentrant {
        if (block.timestamp < expiryTimestamp || disasterTriggered) revert NotExpired();
        uint256 amount = donorContribution[msg.sender];
        if (amount == 0) revert NoContribution();

        donorContribution[msg.sender] = 0;
        totalRefunded += amount;

        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit DonorRefunded(msg.sender, amount);
    }

    /**
     * @notice AMA-05(b): After a triggered round's `claimDeadline` passes, donors may
     *         reclaim their pro-rata share of unclaimed payouts and any surplus/rounding dust.
     *         Intentionally NOT pausable.
     */
    function refundUnclaimedAfterClaimDeadline() external nonReentrant {
        if (!disasterTriggered) revert NotTriggered();
        if (block.timestamp < claimDeadline) revert ClaimWindowStillOpen();
        uint256 contribution = donorContribution[msg.sender];
        if (contribution == 0 || totalDonations == 0) revert NoContribution();

        if (!sweepPoolSnapshotted) {
            unclaimedSweepPool = address(this).balance;
            sweepPoolSnapshotted = true;
        }
        if (unclaimedSweepPool == 0) revert NothingToClaim();

        uint256 share = (unclaimedSweepPool * contribution) / totalDonations;
        if (share > address(this).balance) {
            share = address(this).balance;
        }
        if (share == 0) revert NothingToClaim();

        donorContribution[msg.sender] = 0;
        totalRefunded += share;

        (bool ok, ) = msg.sender.call{value: share}("");
        if (!ok) revert TransferFailed();
        emit UnclaimedFundsSwept(msg.sender, share);
    }

    function claimableAmount(address beneficiary) external view returns (uint256) {
        if (
            !disasterTriggered ||
            !isBeneficiary[beneficiary] ||
            hasClaimed[beneficiary] ||
            block.timestamp >= claimDeadline
        ) {
            return 0;
        }
        return allocationPerFamily;
    }

    function getAttestationDigest(
        uint256 rainfallMm,
        uint64 deadline
    ) public view returns (bytes32) {
        return
            keccak256(
                abi.encodePacked(
                    block.chainid,
                    address(this),
                    roundId,
                    rainfallMm,
                    deadline
                )
            );
    }

    function _recoverEthSignedSigner(
        bytes32 digest,
        bytes calldata sig
    ) internal pure returns (address) {
        if (sig.length != 65) revert InvalidSignature();
        bytes32 ethSigned = keccak256(
            abi.encodePacked("\x19Ethereum Signed Message:\n32", digest)
        );
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }
        // Reject malleable high-s signatures (EIP-2)
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) {
            revert InvalidSignature();
        }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) revert InvalidSignature();
        address signer = ecrecover(ethSigned, v, r, s);
        if (signer == address(0)) revert InvalidSignature();
        return signer;
    }

    function beneficiaryCount() external view returns (uint256) {
        return beneficiaries.length;
    }

    function oracleCount() external view returns (uint256) {
        return oracles.length;
    }

    function getOracles() external view returns (address[] memory) {
        return oracles;
    }

    function getBeneficiaries() external view returns (address[] memory) {
        return beneficiaries;
    }

    function getAccountingSummary()
        external
        view
        returns (
            uint256 _totalDonations,
            uint256 _totalReserved,
            uint256 _totalClaimed,
            uint256 _totalRefunded,
            uint256 _contractBalance,
            uint256 _unreservedBalance
        )
    {
        uint256 bal = address(this).balance;
        uint256 outstandingReserved = (disasterTriggered && block.timestamp < claimDeadline && totalReserved > totalClaimed)
            ? totalReserved - totalClaimed
            : 0;
        uint256 unreserved = bal > outstandingReserved ? bal - outstandingReserved : 0;
        return (
            totalDonations,
            totalReserved,
            totalClaimed,
            totalRefunded,
            bal,
            unreserved
        );
    }
}

