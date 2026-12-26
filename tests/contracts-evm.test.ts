

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import solc from 'solc';
import { ethers } from 'ethers';
import { createVM } from '@ethereumjs/vm';
import { Common, Hardfork, Mainnet } from '@ethereumjs/common';
import { Account, Address, hexToBytes, bytesToHex } from '@ethereumjs/util';
import {
  buildMerkleProofServer,
  sha256HexNode,
} from '../src/lib/server-crypto.ts';

const MALICIOUS_RECEIVER_SOL = `
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IEscrow {
    function claimPayout() external;
}

contract ReentrancyAttacker {
    IEscrow public target;
    uint256 public attackAttempts;
    bool public reentrantCallSucceeded;

    function setTarget(address _target) external {
        target = IEscrow(_target);
    }

    function launchAttack() external {
        attackAttempts = 0;
        reentrantCallSucceeded = false;
        target.claimPayout();
    }

    receive() external payable {
        if (attackAttempts == 0) {
            attackAttempts += 1;
            (bool ok, ) = address(target).call(abi.encodeWithSignature("claimPayout()"));
            reentrantCallSucceeded = ok;
        }
    }
}
`;

interface CompiledContract {
  abi: ethers.InterfaceAbi;
  bytecode: string;
}

function compileContracts(): Record<string, CompiledContract> {
  const registrySrc = fs.readFileSync(
    path.resolve(process.cwd(), 'contracts/AmaanatRegistry.sol'),
    'utf8'
  );
  const escrowSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'contracts/AmaanatReliefEscrow.sol'),
    'utf8'
  );

  const input = {
    language: 'Solidity',
    sources: {
      'AmaanatRegistry.sol': { content: registrySrc },
      'AmaanatReliefEscrow.sol': { content: escrowSrc },
      'ReentrancyAttacker.sol': { content: MALICIOUS_RECEIVER_SOL },
    },
    settings: {
      evmVersion: 'paris',
      optimizer: { enabled: true, runs: 200 },
      outputSelection: {
        '*': { '*': ['abi', 'evm.bytecode.object'] },
      },
    },
  };

  const output = JSON.parse(solc.compile(JSON.stringify(input))) as {
    errors?: Array<{ severity: string; formattedMessage: string }>;
    contracts?: Record<string, Record<string, { abi: ethers.InterfaceAbi; evm: { bytecode: { object: string } } }>>;
  };

  const fatal = (output.errors ?? []).filter((e) => e.severity === 'error');
  if (fatal.length > 0) {
    throw new Error(`Solidity compilation failed:\n${fatal.map((e) => e.formattedMessage).join('\n')}`);
  }

  return {
    AmaanatRegistry: {
      abi: output.contracts!['AmaanatRegistry.sol']['AmaanatRegistry'].abi,
      bytecode: '0x' + output.contracts!['AmaanatRegistry.sol']['AmaanatRegistry'].evm.bytecode.object,
    },
    AmaanatReliefEscrow: {
      abi: output.contracts!['AmaanatReliefEscrow.sol']['AmaanatReliefEscrow'].abi,
      bytecode: '0x' + output.contracts!['AmaanatReliefEscrow.sol']['AmaanatReliefEscrow'].evm.bytecode.object,
    },
    ReentrancyAttacker: {
      abi: output.contracts!['ReentrancyAttacker.sol']['ReentrancyAttacker'].abi,
      bytecode: '0x' + output.contracts!['ReentrancyAttacker.sol']['ReentrancyAttacker'].evm.bytecode.object,
    },
  };
}

function toAddr(hex: string): Address {
  return new Address(hexToBytes(hex as `0x${string}`));
}

class EvmHarness {
  vm!: Awaited<ReturnType<typeof createVM>>;
  timestamp = 1_750_000_000n;
  chainId = 1n;

  async init(fundedAddresses: string[]) {
    const common = new Common({ chain: Mainnet, hardfork: Hardfork.Paris });
    this.vm = await createVM({ common });
    for (const addr of fundedAddresses) {
      await this.vm.stateManager.putAccount(
        toAddr(addr),
        new Account(0n, ethers.parseEther('100'))
      );
    }
  }

  warp(seconds: bigint) {
    this.timestamp += seconds;
  }

  private blockStub() {
    const ts = this.timestamp;
    return {
      header: {
        number: 100n,
        timestamp: ts,
        gasLimit: 30_000_000n,
        difficulty: 0n,
        baseFeePerGas: 0n,
        coinbase: new Address(new Uint8Array(20)),
        prevRandao: new Uint8Array(32),
      },
    } as never;
  }

  async deploy(caller: string, compiled: CompiledContract, ctorArgs: unknown[] = []): Promise<string> {
    const iface = new ethers.Interface(compiled.abi);
    const encodedArgs = ctorArgs.length > 0 ? iface.encodeDeploy(ctorArgs).slice(2) : '';
    const deployData = compiled.bytecode + encodedArgs;

    const res = await this.vm.evm.runCall({
      caller: toAddr(caller),
      data: hexToBytes(deployData as `0x${string}`),
      gasLimit: 15_000_000n,
      block: this.blockStub(),
    });
    if (res.execResult.exceptionError) {
      throw new Error(`Deploy reverted: ${res.execResult.exceptionError.error}`);
    }
    assert.ok(res.createdAddress, 'Expected deployed contract address');
    return res.createdAddress.toString();
  }

  async call(
    caller: string,
    to: string,
    abi: ethers.InterfaceAbi,
    fn: string,
    args: unknown[] = [],
    value = 0n
  ): Promise<{ ok: boolean; returnData: Uint8Array; decoded?: ethers.Result; errorName?: string }> {
    const iface = new ethers.Interface(abi);
    const data = iface.encodeFunctionData(fn, args);
    const res = await this.vm.evm.runCall({
      caller: toAddr(caller),
      to: toAddr(to),
      data: hexToBytes(data as `0x${string}`),
      value,
      gasLimit: 10_000_000n,
      block: this.blockStub(),
    });
    if (res.execResult.exceptionError) {
      let errorName: string = String(res.execResult.exceptionError.error);
      if (res.execResult.returnValue.length >= 4) {
        try {
          const parsed = iface.parseError(bytesToHex(res.execResult.returnValue));
          if (parsed) errorName = parsed.name;
        } catch {
          // keep default
        }
      }
      return { ok: false, returnData: res.execResult.returnValue, errorName };
    }
    let decoded: ethers.Result | undefined;
    try {
      decoded = iface.decodeFunctionResult(fn, bytesToHex(res.execResult.returnValue));
    } catch {
      // void function
    }
    return { ok: true, returnData: res.execResult.returnValue, decoded };
  }

  async sendEth(caller: string, to: string, value: bigint): Promise<{ ok: boolean; errorName?: string }> {
    const res = await this.vm.evm.runCall({
      caller: toAddr(caller),
      to: toAddr(to),
      data: new Uint8Array(),
      value,
      gasLimit: 2_000_000n,
      block: this.blockStub(),
    });
    if (res.execResult.exceptionError) {
      return { ok: false, errorName: res.execResult.exceptionError.error };
    }
    return { ok: true };
  }

  async getBalance(addr: string): Promise<bigint> {
    const acc = await this.vm.stateManager.getAccount(toAddr(addr));
    return acc?.balance ?? 0n;
  }
}

describe('Solidity Smart Contracts — Real EVM Execution (AMA-03, AMA-04, AMA-05, AMA-06)', () => {
  const compiled = compileContracts();
  const adminWallet = new ethers.Wallet('0x' + '11'.repeat(32));
  const newAdminWallet = new ethers.Wallet('0x' + '12'.repeat(32));
  const oracle1 = new ethers.Wallet('0x' + '21'.repeat(32));
  const oracle2 = new ethers.Wallet('0x' + '22'.repeat(32));
  const oracle3 = new ethers.Wallet('0x' + '23'.repeat(32));
  const donor1 = new ethers.Wallet('0x' + '31'.repeat(32));
  const donor2 = new ethers.Wallet('0x' + '32'.repeat(32));
  const ben1 = new ethers.Wallet('0x' + '41'.repeat(32));
  const ben2 = new ethers.Wallet('0x' + '42'.repeat(32));
  const owner = new ethers.Wallet('0x' + '51'.repeat(32));
  const attacker = new ethers.Wallet('0x' + '52'.repeat(32));
  const recoveredOwner = new ethers.Wallet('0x' + '53'.repeat(32));
  const g1 = new ethers.Wallet('0x' + '61'.repeat(32));
  const g2 = new ethers.Wallet('0x' + '62'.repeat(32));
  const g3 = new ethers.Wallet('0x' + '63'.repeat(32));

  const allAddrs = [
    adminWallet.address,
    newAdminWallet.address,
    oracle1.address,
    oracle2.address,
    oracle3.address,
    donor1.address,
    donor2.address,
    ben1.address,
    ben2.address,
    owner.address,
    attacker.address,
    recoveredOwner.address,
    g1.address,
    g2.address,
    g3.address,
  ];

  it('AMA-04: allows two different oracles to sign identical (rainfall, deadline) to reach quorum, while blocking same-oracle replay', async () => {
    const evm = new EvmHarness();
    await evm.init(allAddrs);

    const expiry = evm.timestamp + 7n * 86400n;
    const escrowAddr = await evm.deploy(adminWallet.address, compiled.AmaanatReliefEscrow, [
      adminWallet.address,
      200n,
      2,
      ethers.parseEther('1'),
      expiry,
      1n,
      [oracle1.address, oracle2.address, oracle3.address],
      [ben1.address, ben2.address],
    ]);

    // Fund escrow
    const fund = await evm.sendEth(donor1.address, escrowAddr, ethers.parseEther('2'));
    assert.equal(fund.ok, true);

    const deadline = evm.timestamp + 3600n;
    const digestRes = await evm.call(
      adminWallet.address,
      escrowAddr,
      compiled.AmaanatReliefEscrow.abi,
      'getAttestationDigest',
      [250n, deadline]
    );
    assert.equal(digestRes.ok, true);
    const digestHex = digestRes.decoded![0] as string;

    const sig1 = await oracle1.signMessage(ethers.getBytes(digestHex));
    const sig2 = await oracle2.signMessage(ethers.getBytes(digestHex));

    // Oracle 1 submits signed attestation -> succeeds (quorum 1/2)
    const sub1 = await evm.call(
      attacker.address,
      escrowAddr,
      compiled.AmaanatReliefEscrow.abi,
      'submitSignedAttestation',
      [250n, deadline, sig1]
    );
    assert.equal(sub1.ok, true, `Oracle 1 signed attestation failed: ${sub1.errorName}`);

    // Oracle 1 replaying exact same signature MUST revert
    const replay1 = await evm.call(
      attacker.address,
      escrowAddr,
      compiled.AmaanatReliefEscrow.abi,
      'submitSignedAttestation',
      [250n, deadline, sig1]
    );
    assert.equal(replay1.ok, false, 'Same oracle replaying signed attestation must revert');

    // Oracle 2 submits signed attestation for the IDENTICAL (rainfall, deadline) -> MUST succeed and trigger quorum!
    const sub2 = await evm.call(
      attacker.address,
      escrowAddr,
      compiled.AmaanatReliefEscrow.abi,
      'submitSignedAttestation',
      [250n, deadline, sig2]
    );
    assert.equal(
      sub2.ok,
      true,
      `AMA-04: Second distinct oracle signing identical reading must reach quorum, got error: ${sub2.errorName}`
    );

    const triggered = await evm.call(
      adminWallet.address,
      escrowAddr,
      compiled.AmaanatReliefEscrow.abi,
      'disasterTriggered'
    );
    assert.equal(triggered.decoded![0], true, 'Relief must be triggered after 2-of-3 signed quorum');
  });

  it('AMA-05: blocks reentrancy via malicious receiver, prevents pause from freezing claims/refunds, uses O(1) allocation, and allows post-claim-deadline sweep', async () => {
    const evm = new EvmHarness();
    await evm.init(allAddrs);

    // Deploy real malicious reentrancy receiver contract and register it as a beneficiary
    const attackerContract = await evm.deploy(attacker.address, compiled.ReentrancyAttacker);

    const expiry = evm.timestamp + 7n * 86400n;
    const escrowAddr = await evm.deploy(adminWallet.address, compiled.AmaanatReliefEscrow, [
      adminWallet.address,
      200n,
      2,
      ethers.parseEther('1'),
      expiry,
      2n,
      [oracle1.address, oracle2.address, oracle3.address],
      [attackerContract, ben1.address, ben2.address],
    ]);

    // Zero-value donation must revert
    const zeroDon = await evm.sendEth(donor1.address, escrowAddr, 0n);
    assert.equal(zeroDon.ok, false, 'Zero-value donation must revert');

    // Fund 3.000000000000000002 ETH (leaves 2 wei rounding dust + 1 ETH unclaimed by ben2)
    await evm.sendEth(donor1.address, escrowAddr, ethers.parseEther('2') + 2n);
    await evm.sendEth(donor2.address, escrowAddr, ethers.parseEther('1'));

    // Trigger via 2 oracles
    const dl = evm.timestamp + 3600n;
    await evm.call(oracle1.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'submitRainfallReading', [220n, dl]);
    const trig = await evm.call(oracle2.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'submitRainfallReading', [230n, dl]);
    assert.equal(trig.ok, true);

    // Pause contract as admin — MUST NOT freeze beneficiary claims!
    await evm.call(adminWallet.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'setPaused', [true]);

    // Non-beneficiary claim must revert
    const unauthClaim = await evm.call(attacker.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'claimPayout');
    assert.equal(unauthClaim.ok, false);

    // Real malicious receiver attempts nested claimPayout inside receive() while contract is PAUSED
    await evm.call(attacker.address, attackerContract, compiled.ReentrancyAttacker.abi, 'setTarget', [escrowAddr]);
    const attackRes = await evm.call(attacker.address, attackerContract, compiled.ReentrancyAttacker.abi, 'launchAttack');
    assert.equal(
      attackRes.ok,
      true,
      `AMA-05(a): Pausing must NOT freeze legitimate beneficiary claimPayout (${attackRes.errorName})`
    );

    const reentered = await evm.call(attacker.address, attackerContract, compiled.ReentrancyAttacker.abi, 'reentrantCallSucceeded');
    assert.equal(reentered.decoded![0], false, 'Nested reentrant claimPayout MUST revert');
    assert.equal(await evm.getBalance(attackerContract), ethers.parseEther('1'), 'Attacker must receive only single payout');

    // Duplicate claim by ben1 after first claim must revert
    const b1Claim1 = await evm.call(ben1.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'claimPayout');
    assert.equal(b1Claim1.ok, true);
    const b1Claim2 = await evm.call(ben1.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'claimPayout');
    assert.equal(b1Claim2.ok, false);

    // Check O(1) allocationPerFamily scalar exists (AMA-05c)
    const allocRes = await evm.call(adminWallet.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'allocationPerFamily');
    assert.equal(allocRes.ok, true, 'AMA-05(c): allocationPerFamily scalar must exist (no O(n) loop)');
    assert.equal(allocRes.decoded![0], ethers.parseEther('1'));

    // Warp past claimDeadline (30 days + 1s) -> ben2 missed window -> donors reclaim remaining balance + dust (AMA-05b)
    evm.warp(30n * 86400n + 10n);
    const lateClaim = await evm.call(ben2.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'claimPayout');
    assert.equal(lateClaim.ok, false, 'Claims after claimDeadline must revert');

    const d1Before = await evm.getBalance(donor1.address);
    const sweep1 = await evm.call(donor1.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'refundUnclaimedAfterClaimDeadline');
    assert.equal(sweep1.ok, true, `AMA-05(b): Donor must be able to sweep unclaimed funds after deadline (${sweep1.errorName})`);
    assert.ok((await evm.getBalance(donor1.address)) > d1Before);

    // Expired non-triggered escrow refund must also work even when paused!
    const evm2 = new EvmHarness();
    await evm2.init(allAddrs);
    const expiry2 = evm2.timestamp + 100n;
    const escrow2 = await evm2.deploy(adminWallet.address, compiled.AmaanatReliefEscrow, [
      adminWallet.address,
      200n,
      2,
      ethers.parseEther('1'),
      expiry2,
      3n,
      [oracle1.address, oracle2.address],
      [ben1.address],
    ]);
    await evm2.sendEth(donor1.address, escrow2, ethers.parseEther('1'));
    await evm2.call(adminWallet.address, escrow2, compiled.AmaanatReliefEscrow.abi, 'setPaused', [true]);
    evm2.warp(200n);
    const refundPaused = await evm2.call(donor1.address, escrow2, compiled.AmaanatReliefEscrow.abi, 'refundAfterExpiry');
    assert.equal(
      refundPaused.ok,
      true,
      `AMA-05(a): Admin pause must NOT block donor refundAfterExpiry (${refundPaused.errorName})`
    );
  });

  it('AMA-03 (Solidity) & AMA-06: verifies Merkle v2 vectors on-chain, prevents front-running, enforces recovery timelock, atomic supersede, two-step admin, and pause-safe recovery', async () => {
    const evm = new EvmHarness();
    await evm.init(allAddrs);

    const regAddr = await evm.deploy(adminWallet.address, compiled.AmaanatRegistry, [
      adminWallet.address,
      7n * 86400n,
    ]);

    // 1. AMA-03 Cross-implementation Merkle v2 verification in Solidity
    const leaves = ['amaanat-vector-0', 'amaanat-vector-1', 'amaanat-vector-2'].map((s) =>
      sha256HexNode(s)
    );
    const proof2 = buildMerkleProofServer(leaves, 2)!;
    const anchorRes = await evm.call(
      adminWallet.address,
      regAddr,
      compiled.AmaanatRegistry.abi,
      'anchorCheckpoint',
      ['0x' + proof2.rootHash, 3]
    );
    assert.equal(anchorRes.ok, true);

    const verifyOk = await evm.call(
      owner.address,
      regAddr,
      compiled.AmaanatRegistry.abi,
      'verifyInclusion',
      [
        0n,
        '0x' + leaves[2],
        proof2.steps.map((s) => '0x' + s.siblingHash),
        proof2.steps.map((s) => s.position === 'left'),
      ]
    );
    assert.equal(verifyOk.ok, true);
    assert.equal(
      verifyOk.decoded![0],
      true,
      'AMA-03: Solidity verifyInclusion MUST agree with TS Merkle v2 root & proof'
    );

    // 2. AMA-06(a): Front-running protection — attacker seeing public commitment cannot block victim from sealing
    const publicCommitment = '0x' + sha256HexNode('public-qr-commitment');
    const tag = '0x' + sha256HexNode('LAND_DEED');
    const attackerSeal = await evm.call(
      attacker.address,
      regAddr,
      compiled.AmaanatRegistry.abi,
      'sealRecord',
      [publicCommitment, tag, [g1.address, g2.address, g3.address], 2]
    );
    assert.equal(attackerSeal.ok, true);

    const victimSeal = await evm.call(
      owner.address,
      regAddr,
      compiled.AmaanatRegistry.abi,
      'sealRecord',
      [publicCommitment, tag, [g1.address, g2.address, g3.address], 2]
    );
    assert.equal(
      victimSeal.ok,
      true,
      `AMA-06(a): Victim must still be able to seal commitment even if attacker front-ran it (${victimSeal.errorName})`
    );
    const victimRecordId = victimSeal.decoded?.[0] as string;
    assert.ok(victimRecordId && victimRecordId.length === 66, 'sealRecord must return owner-bound recordId');

    // 3. AMA-06(b) & (e): Recovery timelock + works while paused + owner can cancel before timelock expires
    await evm.call(adminWallet.address, regAddr, compiled.AmaanatRegistry.abi, 'setPaused', [true]);

    const app1 = await evm.call(g1.address, regAddr, compiled.AmaanatRegistry.abi, 'approveRecovery', [
      victimRecordId,
      recoveredOwner.address,
    ]);
    assert.equal(app1.ok, true, `AMA-06(e): Guardian recovery must work even while paused (${app1.errorName})`);

    const app2 = await evm.call(g2.address, regAddr, compiled.AmaanatRegistry.abi, 'approveRecovery', [
      victimRecordId,
      recoveredOwner.address,
    ]);
    assert.equal(app2.ok, true);

    // Owner must STILL be original owner right after threshold reached (timelock active!)
    const recAfterQuorum = await evm.call(owner.address, regAddr, compiled.AmaanatRegistry.abi, 'records', [victimRecordId]);
    assert.equal(
      (recAfterQuorum.decoded![2] as string).toLowerCase(),
      owner.address.toLowerCase(),
      'AMA-06(b): Recovery must NOT execute immediately without timelock'
    );

    // Immediate executeRecovery must fail before timelock elapses
    const earlyExec = await evm.call(g1.address, regAddr, compiled.AmaanatRegistry.abi, 'executeRecovery', [victimRecordId]);
    assert.equal(earlyExec.ok, false, 'executeRecovery must revert before timelock elapses');

    // Owner cancels during timelock -> works!
    const cancel = await evm.call(owner.address, regAddr, compiled.AmaanatRegistry.abi, 'cancelRecovery', [victimRecordId]);
    assert.equal(cancel.ok, true);

    // Re-run recovery, warp past timelock, then executeRecovery -> ownership transfers!
    await evm.call(g1.address, regAddr, compiled.AmaanatRegistry.abi, 'approveRecovery', [victimRecordId, recoveredOwner.address]);
    await evm.call(g2.address, regAddr, compiled.AmaanatRegistry.abi, 'approveRecovery', [victimRecordId, recoveredOwner.address]);
    evm.warp(2n * 86400n + 10n);
    const execOk = await evm.call(g1.address, regAddr, compiled.AmaanatRegistry.abi, 'executeRecovery', [victimRecordId]);
    assert.equal(execOk.ok, true, `executeRecovery after timelock must succeed (${execOk.errorName})`);
    const recAfterExec = await evm.call(owner.address, regAddr, compiled.AmaanatRegistry.abi, 'records', [victimRecordId]);
    assert.equal(
      (recAfterExec.decoded![2] as string).toLowerCase(),
      recoveredOwner.address.toLowerCase(),
      'Ownership must transfer after timelock + executeRecovery'
    );

    // 4. AMA-06(c): supersedeRecord atomically revokes old AND registers new record
    await evm.call(adminWallet.address, regAddr, compiled.AmaanatRegistry.abi, 'setPaused', [false]);
    const newCommitment = '0x' + sha256HexNode('superseded-v2-commitment');
    const sup = await evm.call(
      recoveredOwner.address,
      regAddr,
      compiled.AmaanatRegistry.abi,
      'supersedeRecord',
      [victimRecordId, newCommitment]
    );
    assert.equal(sup.ok, true, `supersedeRecord failed: ${sup.errorName}`);
    const newRecordId = sup.decoded?.[0] as string;
    const newRec = await evm.call(recoveredOwner.address, regAddr, compiled.AmaanatRegistry.abi, 'records', [newRecordId]);
    assert.ok((newRec.decoded![3] as bigint) > 0n, 'AMA-06(c): supersedeRecord must register the new record');

    // 5. AMA-06(d): Two-step admin transfer
    const prop = await evm.call(adminWallet.address, regAddr, compiled.AmaanatRegistry.abi, 'proposeAdmin', [newAdminWallet.address]);
    assert.equal(prop.ok, true, 'AMA-06(d): proposeAdmin must exist');
    const wrongAccept = await evm.call(attacker.address, regAddr, compiled.AmaanatRegistry.abi, 'acceptAdmin');
    assert.equal(wrongAccept.ok, false, 'Non-pending address cannot acceptAdmin');
    const accept = await evm.call(newAdminWallet.address, regAddr, compiled.AmaanatRegistry.abi, 'acceptAdmin');
    assert.equal(accept.ok, true, 'Pending admin must be able to acceptAdmin');
    const currentAdmin = await evm.call(newAdminWallet.address, regAddr, compiled.AmaanatRegistry.abi, 'admin');
    assert.equal((currentAdmin.decoded![0] as string).toLowerCase(), newAdminWallet.address.toLowerCase());
  });

  it('Boundary & negative assertions: rejects unauthorized callers, bad/high-s/non-oracle signatures, expired deadlines, below-threshold readings, invalid constructors, and Merkle second-preimage attacks', async () => {
    const evm = new EvmHarness();
    await evm.init(allAddrs);

    // 1. Constructor bounds on Escrow
    const expiry = evm.timestamp + 3600n;
    await assert.rejects(
      () =>
        evm.deploy(adminWallet.address, compiled.AmaanatReliefEscrow, [
          adminWallet.address,
          0n, // zero threshold
          2,
          ethers.parseEther('1'),
          expiry,
          10n,
          [oracle1.address, oracle2.address],
          [ben1.address],
        ]),
      /Deploy reverted/
    );
    await assert.rejects(
      () =>
        evm.deploy(adminWallet.address, compiled.AmaanatReliefEscrow, [
          adminWallet.address,
          200n,
          2,
          0n, // zero payout
          expiry,
          10n,
          [oracle1.address, oracle2.address],
          [ben1.address],
        ]),
      /Deploy reverted/
    );

    const escrowAddr = await evm.deploy(adminWallet.address, compiled.AmaanatReliefEscrow, [
      adminWallet.address,
      200n,
      2,
      ethers.parseEther('1'),
      expiry,
      11n,
      [oracle1.address, oracle2.address],
      [ben1.address],
    ]);
    await evm.sendEth(donor1.address, escrowAddr, ethers.parseEther('1'));

    // 2. Non-admin cannot pause escrow
    const badPause = await evm.call(attacker.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'setPaused', [true]);
    assert.equal(badPause.ok, false);
    assert.equal(badPause.errorName, 'NotAdmin');

    // 3. Below-threshold reading reverts with ThresholdNotMet
    const dl = evm.timestamp + 600n;
    const lowRain = await evm.call(oracle1.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'submitRainfallReading', [150n, dl]);
    assert.equal(lowRain.ok, false);
    assert.equal(lowRain.errorName, 'ThresholdNotMet');

    // 4. Expired deadline reverts with AttestationExpired
    const pastDl = evm.timestamp - 10n;
    const expRead = await evm.call(oracle1.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'submitRainfallReading', [250n, pastDl]);
    assert.equal(expRead.ok, false);
    assert.equal(expRead.errorName, 'AttestationExpired');

    // 5. Non-oracle signed attestation reverts with NotOracle
    const digestRes = await evm.call(adminWallet.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'getAttestationDigest', [250n, dl]);
    const digestHex = digestRes.decoded![0] as string;
    const nonOracleSig = await attacker.signMessage(ethers.getBytes(digestHex));
    const nonOracleSub = await evm.call(attacker.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'submitSignedAttestation', [250n, dl, nonOracleSig]);
    assert.equal(nonOracleSub.ok, false);
    assert.equal(nonOracleSub.errorName, 'NotOracle');

    // 6. Malformed signature length reverts with InvalidSignature
    const shortSig = await evm.call(attacker.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'submitSignedAttestation', [250n, dl, '0x1234']);
    assert.equal(shortSig.ok, false);
    assert.equal(shortSig.errorName, 'InvalidSignature');

    // 7. Malleated high-s signature reverts with InvalidSignature
    const validSig = ethers.Signature.from(await oracle1.signMessage(ethers.getBytes(digestHex)));
    const secp256k1N = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141');
    const highS = secp256k1N - BigInt(validSig.s);
    const flippedV = validSig.v === 27 ? 28 : 27;
    const highSSig = ethers.concat([
      validSig.r,
      ethers.toBeHex(highS, 32),
      ethers.toBeHex(flippedV, 1),
    ]);
    const highSSub = await evm.call(attacker.address, escrowAddr, compiled.AmaanatReliefEscrow.abi, 'submitSignedAttestation', [250n, dl, highSSig]);
    assert.equal(highSSub.ok, false);
    assert.equal(highSSub.errorName, 'InvalidSignature');

    // 8. Registry: non-publisher cannot anchor checkpoint & Merkle v2 rejects internal-node second-preimage
    const regAddr = await evm.deploy(adminWallet.address, compiled.AmaanatRegistry, [adminWallet.address, 86400n]);
    const leaves = ['alpha', 'beta'].map((s) => sha256HexNode(s));
    const proof0 = buildMerkleProofServer(leaves, 0)!;

    const unauthAnchor = await evm.call(attacker.address, regAddr, compiled.AmaanatRegistry.abi, 'anchorCheckpoint', ['0x' + proof0.rootHash, 2]);
    assert.equal(unauthAnchor.ok, false);
    assert.equal(unauthAnchor.errorName, 'NotRootPublisher');

    const okAnchor = await evm.call(adminWallet.address, regAddr, compiled.AmaanatRegistry.abi, 'anchorCheckpoint', ['0x' + proof0.rootHash, 2]);
    assert.equal(okAnchor.ok, true);

    // Presenting the root itself (internal node) as a 0-step leaf MUST return false because of 0x00 leaf domain prefix
    const secondPreimage = await evm.call(owner.address, regAddr, compiled.AmaanatRegistry.abi, 'verifyInclusion', [
      0n,
      '0x' + proof0.rootHash,
      [],
      [],
    ]);
    assert.equal(secondPreimage.ok, true);
    assert.equal(secondPreimage.decoded![0], false, 'AMA-03: Internal node must NOT verify as a 0-step leaf');
  });

  it('expires approved wallet recoveries in AmaanatRegistry and allows fresh replacement after expiry', async () => {
    const evm = new EvmHarness();
    await evm.init(allAddrs);

    const ttl = 86400n;
    const regAddr = await evm.deploy(adminWallet.address, compiled.AmaanatRegistry, [
      adminWallet.address,
      ttl,
    ]);
    const seal = await evm.call(owner.address, regAddr, compiled.AmaanatRegistry.abi, 'sealRecord', [
      '0x' + sha256HexNode('evm-approved-expiry'),
      '0x' + sha256HexNode('HOUSE'),
      [g1.address, g2.address, g3.address],
      2,
    ]);
    const recordId = seal.decoded![0] as string;

    await evm.call(g1.address, regAddr, compiled.AmaanatRegistry.abi, 'approveRecovery', [recordId, attacker.address]);
    await evm.call(g2.address, regAddr, compiled.AmaanatRegistry.abi, 'approveRecovery', [recordId, attacker.address]);

    const status = await evm.call(owner.address, regAddr, compiled.AmaanatRegistry.abi, 'getRecoveryStatus', [recordId, 0n]);
    const expiresAt = status.decoded![1] as bigint;
    const readyAt = status.decoded![2] as bigint;
    assert.equal(expiresAt, readyAt + ttl);

    // Late 3rd approval must NOT extend expiresAt
    await evm.call(g3.address, regAddr, compiled.AmaanatRegistry.abi, 'approveRecovery', [recordId, attacker.address]);
    const statusAfter3rd = await evm.call(owner.address, regAddr, compiled.AmaanatRegistry.abi, 'getRecoveryStatus', [recordId, 0n]);
    assert.equal(statusAfter3rd.decoded![1], expiresAt);

    // Past timelock, still inside execution window -> expireStaleRecovery reverts
    evm.warp(2n * 86400n + 1n);
    const earlyExpire = await evm.call(g1.address, regAddr, compiled.AmaanatRegistry.abi, 'expireStaleRecovery', [recordId]);
    assert.equal(earlyExpire.ok, false);
    assert.equal(earlyExpire.errorName, 'RecoveryNotExpired');

    // Past expiresAt -> executeRecovery reverts with RecoveryExpired
    evm.warp(ttl);
    const expiredExec = await evm.call(attacker.address, regAddr, compiled.AmaanatRegistry.abi, 'executeRecovery', [recordId]);
    assert.equal(expiredExec.ok, false);
    assert.equal(expiredExec.errorName, 'RecoveryExpired');

    // Fresh approval for corrected address auto-advances nonce and completes after timelock
    assert.equal((await evm.call(g1.address, regAddr, compiled.AmaanatRegistry.abi, 'approveRecovery', [recordId, recoveredOwner.address])).ok, true);
    assert.equal((await evm.call(g2.address, regAddr, compiled.AmaanatRegistry.abi, 'approveRecovery', [recordId, recoveredOwner.address])).ok, true);
    evm.warp(2n * 86400n + 1n);
    const execOk = await evm.call(g1.address, regAddr, compiled.AmaanatRegistry.abi, 'executeRecovery', [recordId]);
    assert.equal(execOk.ok, true);
    const rec = await evm.call(recoveredOwner.address, regAddr, compiled.AmaanatRegistry.abi, 'records', [recordId]);
    assert.equal((rec.decoded![2] as string).toLowerCase(), recoveredOwner.address.toLowerCase());
  });
});

