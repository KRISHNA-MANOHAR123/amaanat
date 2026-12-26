

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ethers } from 'ethers';
import { computeReliefAccounting } from '../src/lib/relief-accounting.ts';
import {
  formatWeb3Error,
  getDeploymentConfig,
  saveRuntimeDeployment,
  clearRuntimeDeployment,
} from '../src/lib/web3.ts';

function withMockWindow(fn: (storage: Map<string, string>) => Promise<void> | void) {
  const storage = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    },
  };
  return Promise.resolve()
    .then(() => fn(storage))
    .finally(() => {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    });
}

describe('Item 14: Web3 client & relief accounting hardening', () => {
  it('1. web3.ts uses full compiled REGISTRY_ARTIFACT.abi & ESCROW_ARTIFACT.abi (with 5-arg ReliefTriggered and custom errors)', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/web3.ts'), 'utf8');
    assert.ok(
      src.includes('REGISTRY_ARTIFACT') && src.includes('ESCROW_ARTIFACT'),
      'web3.ts must use REGISTRY_ARTIFACT and ESCROW_ARTIFACT from contract-artifacts'
    );
    assert.ok(
      !src.includes('event ReliefTriggered(uint256 timestamp, uint8 quorumReached, uint256 totalReserved)'),
      'web3.ts must NOT contain the outdated 3-field ReliefTriggered ABI string'
    );
  });

  it('2. formatWeb3Error does not misclassify unrelated "denied" or "sepolia" errors, while still catching wallet rejections and custom errors', () => {
    // Unrelated "denied" (e.g. RPC access denied) must NOT say "Transaction was cancelled in your wallet"
    const rpcDenied = formatWeb3Error(new Error('RPC endpoint access denied (403)'));
    assert.ok(
      !rpcDenied.includes('cancelled in your wallet'),
      `Bare "denied" should not be misclassified as user wallet cancellation; got: ${rpcDenied}`
    );

    // Unrelated "sepolia" error (e.g. RPC timeout) must NOT say "Switch your wallet to the Sepolia testnet"
    const sepoliaTimeout = formatWeb3Error(new Error('Sepolia RPC gateway timeout (504)'));
    assert.ok(
      !sepoliaTimeout.includes('Switch your wallet to the Sepolia testnet'),
      `Bare "sepolia" should not be misclassified as wrong network; got: ${sepoliaTimeout}`
    );

    // Real wallet rejection (code 4001 / ACTION_REJECTED / user rejected) MUST still classify properly
    assert.ok(formatWeb3Error({ code: 4001, message: 'MetaMask Tx Signature: User denied transaction signature.' }).includes('cancelled in your wallet'));
    assert.ok(formatWeb3Error({ code: 'ACTION_REJECTED', message: 'action rejected' }).includes('cancelled in your wallet'));

    // Real wrong-network error MUST still classify properly
    assert.ok(formatWeb3Error(new Error('Wrong network: switch wallet to Sepolia')).includes('Switch your wallet'));
  });

  it('3. getDeploymentConfig strictly requires https:// for explorerUrl and rejects javascript:, http:, data:', async () => {
    await withMockWindow(() => {
      for (const badUrl of [
        'javascript:alert(1)',
        'http://sepolia.etherscan.io',
        'data:text/html,<script>alert(1)</script>',
        'ftp://sepolia.etherscan.io',
        'not-a-url',
      ]) {
        saveRuntimeDeployment({
          networkName: 'Sepolia',
          chainId: 11155111,
          explorerUrl: badUrl,
          registryAddress: '0x' + '11'.repeat(20),
        });
        const cfg = getDeploymentConfig();
        assert.equal(
          cfg.explorerUrl,
          '',
          `explorerUrl "${badUrl}" must be rejected (got "${cfg.explorerUrl}")`
        );
      }

      saveRuntimeDeployment({
        networkName: 'Sepolia',
        chainId: 11155111,
        explorerUrl: 'https://sepolia.etherscan.io/',
        registryAddress: '0x' + '11'.repeat(20),
      });
      assert.equal(getDeploymentConfig().explorerUrl, 'https://sepolia.etherscan.io');
      clearRuntimeDeployment();
    });
  });

  it('4. computeReliefAccounting stops counting outstandingReserved once claimDeadline has passed', () => {
    const nowUnix = 1_800_000_000;
    const beforeDeadline = computeReliefAccounting({
      totalDonations: 1000,
      totalReserved: 600,
      totalClaimed: 200,
      totalRefunded: 0,
      disasterTriggered: true,
      claimDeadline: nowUnix + 3600,
      nowUnix,
    } as Parameters<typeof computeReliefAccounting>[0]);
    assert.equal(beforeDeadline.outstandingReserved, 400);
    assert.equal(beforeDeadline.availableBalance, 400);

    const afterDeadline = computeReliefAccounting({
      totalDonations: 1000,
      totalReserved: 600,
      totalClaimed: 200,
      totalRefunded: 0,
      disasterTriggered: true,
      claimDeadline: nowUnix - 1,
      nowUnix,
    } as Parameters<typeof computeReliefAccounting>[0]);
    assert.equal(
      afterDeadline.outstandingReserved,
      0,
      'After claimDeadline passes, unclaimed reserved funds are sweepable so outstandingReserved must be 0'
    );
    assert.equal(afterDeadline.availableBalance, 800);
  });

  it('5. web3.ts exports hardened helpers for escrow deployment validation, multi-guardian seal args, event-based commitment lookup, full oracle reading, and oracle chain check', async () => {
    const web3Mod = (await import('../src/lib/web3.ts')) as Record<string, unknown>;

    // A. prepareSealRecordArgs supports real multi-guardian lists and explicitly flags single-guardian demo
    assert.equal(typeof web3Mod.prepareSealRecordArgs, 'function', 'Expected prepareSealRecordArgs helper');
    const prepareSeal = web3Mod.prepareSealRecordArgs as (p: {
      ownerAddress: string;
      commitmentHash: string;
      category: string;
      guardianThreshold: number;
      guardians?: string[];
    }) => {
      guardians: string[];
      threshold: number;
      guardianMode: 'multi-guardian' | 'single-guardian-demo';
    };

    const g1 = new ethers.Wallet('0x' + '01'.repeat(32)).address;
    const g2 = new ethers.Wallet('0x' + '02'.repeat(32)).address;
    const g3 = new ethers.Wallet('0x' + '03'.repeat(32)).address;
    const commitment = 'a'.repeat(64);

    const multi = prepareSeal({
      ownerAddress: g1,
      commitmentHash: commitment,
      category: 'LAND_DEED',
      guardianThreshold: 2,
      guardians: [g1, g2, g3],
    });
    assert.equal(multi.guardianMode, 'multi-guardian');
    assert.equal(multi.threshold, 2);
    assert.equal(multi.guardians.length, 3);

    const demo = prepareSeal({
      ownerAddress: g1,
      commitmentHash: commitment,
      category: 'LAND_DEED',
      guardianThreshold: 2,
    });
    assert.equal(demo.guardianMode, 'single-guardian-demo');
    assert.equal(demo.threshold, 1);
    assert.deepEqual(demo.guardians, [g1]);

    // Invalid threshold > guardians.length must throw
    assert.throws(() =>
      prepareSeal({
        ownerAddress: g1,
        commitmentHash: commitment,
        category: 'LAND_DEED',
        guardianThreshold: 4,
        guardians: [g1, g2],
      })
    );

    // B. validateAndBuildEscrowDeployParams enforces oracle/beneficiary bounds and configurable expiry/round/payout
    assert.equal(
      typeof web3Mod.validateAndBuildEscrowDeployParams,
      'function',
      'Expected validateAndBuildEscrowDeployParams helper'
    );
    const validateEscrow = web3Mod.validateAndBuildEscrowDeployParams as (p: {
      oracles: string[];
      beneficiaries: string[];
      thresholdMm: number;
      requiredOracles: number;
      expiryTimestamp?: number;
      expirySeconds?: number;
      roundId?: number;
      payoutPerFamilyEth?: string;
      nowUnix?: number;
    }) => {
      expiryTimestamp: bigint;
      roundId: bigint;
      payoutPerFamilyWei: bigint;
    };

    // requiredOracles > oracles.length must throw
    assert.throws(() =>
      validateEscrow({
        oracles: [g1],
        beneficiaries: [g2],
        thresholdMm: 140,
        requiredOracles: 2,
      })
    );
    // requiredOracles < 1 must throw
    assert.throws(() =>
      validateEscrow({
        oracles: [g1],
        beneficiaries: [g2],
        thresholdMm: 140,
        requiredOracles: 0,
      })
    );
    // empty beneficiaries must throw
    assert.throws(() =>
      validateEscrow({
        oracles: [g1],
        beneficiaries: [],
        thresholdMm: 140,
        requiredOracles: 1,
      })
    );
    // > 500 beneficiaries must throw
    const tooManyBens = Array.from({ length: 501 }, (_, i) =>
      ethers.getAddress('0x' + (i + 1).toString(16).padStart(40, '0'))
    );
    assert.throws(() =>
      validateEscrow({
        oracles: [g1],
        beneficiaries: tooManyBens,
        thresholdMm: 140,
        requiredOracles: 1,
      })
    );

    // Configurable expiry, roundId, payoutPerFamilyEth
    const nowUnix = 1_800_000_000;
    const built = validateEscrow({
      oracles: [g1, g2],
      beneficiaries: [g3],
      thresholdMm: 150,
      requiredOracles: 2,
      expirySeconds: 14 * 86400,
      roundId: 7,
      payoutPerFamilyEth: '0.05',
      nowUnix,
    });
    assert.equal(built.expiryTimestamp, BigInt(nowUnix + 14 * 86400));
    assert.equal(built.roundId, 7n);
    assert.equal(built.payoutPerFamilyWei, ethers.parseEther('0.05'));

    // C. Source checks for submitRainfallReadingOnChain chain check, no 10-oracle cap, no swallowed estimateGas fallback, and RecordSealed event lookup
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/web3.ts'), 'utf8');
    assert.ok(
      !src.includes('Math.min(Number(oracleCount), 10)'),
      'readEscrowStatusOnChain must NOT cap oracle reads at 10'
    );
    assert.ok(
      !src.includes('gasLimit = 2_800_000n') && !src.includes('gasLimit = 2_400_000n'),
      'deploy functions must NOT swallow estimateGas reverts with hardcoded gasLimit fallbacks'
    );
    assert.ok(
      src.includes('RecordSealed'),
      'verifyCommitmentOnChain must query RecordSealed events when ownerAddress is omitted'
    );
    const submitSection = src.slice(src.indexOf('export async function submitRainfallReadingOnChain'));
    const submitBody = submitSection.slice(0, submitSection.indexOf('export async function switchToSepolia'));
    assert.ok(
      submitBody.includes('getNetwork()') && submitBody.includes('cfg.chainId'),
      'submitRainfallReadingOnChain must verify connected network matches cfg.chainId'
    );
  });

  it('6. behavioral checks: RecordSealed event lookup without owner, >10 oracle reads, post-claimDeadline unreserved balance, and custom error decoding', async () => {
    const {
      lookupCommitmentWithRegistryContract,
      readEscrowSnapshotWithContract,
      ESCROW_ABI,
    } = await import('../src/lib/web3.ts');

    // A. lookupCommitmentWithRegistryContract without ownerAddress uses RecordSealed logs to find v2 recordId
    const ownerAddr = new ethers.Wallet('0x' + '51'.repeat(32)).address;
    const commitmentHex = 'b'.repeat(64);
    const commitmentBytes32 = `0x${commitmentHex}`;
    const v2RecordId = ethers.solidityPackedKeccak256(['address', 'bytes32'], [ownerAddr, commitmentBytes32]);
    const zeroHash = '0x' + '00'.repeat(32);

    let queriedFilter = false;
    const mockRegistry = {
      records: async (key: string): Promise<[string, string, string, bigint, number, boolean]> => {
        if (key === v2RecordId) {
          return [commitmentBytes32, zeroHash, ownerAddr, 1_750_000_123n, 2, false];
        }
        return [zeroHash, zeroHash, ethers.ZeroAddress, 0n, 0, false];
      },
      filters: {
        RecordSealed: (_recId: null, comm: string) => ({ event: 'RecordSealed', comm }),
      },
      queryFilter: async (filter: unknown) => {
        queriedFilter = true;
        assert.deepEqual(filter, { event: 'RecordSealed', comm: commitmentBytes32 });
        return [{ args: { recordId: v2RecordId } }];
      },
    };

    const lookup = await lookupCommitmentWithRegistryContract(mockRegistry, commitmentHex);
    assert.equal(queriedFilter, true, 'Must query RecordSealed filter when ownerAddress is omitted');
    assert.equal(lookup.found, true);
    assert.equal(lookup.owner, ownerAddr);
    assert.equal(lookup.sealedAt, 1_750_000_123);

    // B. readEscrowSnapshotWithContract reads all 12 oracles (> 10 cap) and zeros outstandingReserved after claimDeadline
    const twelveOracles = Array.from({ length: 12 }, (_, i) =>
      ethers.getAddress('0x' + (i + 100).toString(16).padStart(40, '0'))
    );
    const nowUnix = 1_800_000_000;
    const mockEscrow = {
      attestationCount: async () => 2,
      requiredOracles: async () => 2,
      disasterTriggered: async () => true,
      thresholdMm: async () => 140n,
      totalDonations: async () => ethers.parseEther('3'),
      totalReserved: async () => ethers.parseEther('3'),
      totalClaimed: async () => ethers.parseEther('1'),
      totalRefunded: async () => 0n,
      expiryTimestamp: async () => BigInt(nowUnix + 86400),
      claimDeadline: async () => BigInt(nowUnix - 10), // already passed!
      beneficiaryCount: async () => 3n,
      oracleCount: async () => BigInt(twelveOracles.length),
      getOracles: async () => twelveOracles,
      oracles: async (i: number) => twelveOracles[i],
      hasAttestedThreshold: async () => false,
      latestReadingMm: async () => 0n,
      paused: async () => false,
    };

    const snap = await readEscrowSnapshotWithContract(mockEscrow, ethers.parseEther('2'), nowUnix);
    assert.equal(snap.oracles.length, 12, 'Must read all 12 oracles without capping at 10');
    assert.equal(
      snap.unreservedBalanceEth,
      '2.0',
      'After claimDeadline passes, remaining 2 ETH must be unreserved/sweepable'
    );

    // C. Custom Solidity revert selector decoding via full compiled ABI
    const escrowIface = new ethers.Interface(ESCROW_ABI);
    const insuffSelector = escrowIface.getError('InsufficientEscrowFunds')!.selector;
    const formatted = formatWeb3Error({ data: insuffSelector, message: 'execution reverted' });
    assert.ok(
      formatted.includes('minimum viable payout floor'),
      `Expected decoded InsufficientEscrowFunds message, got: ${formatted}`
    );
  });
});

