

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import solc from 'solc';
import { ethers } from 'ethers';
import { createVM } from '@ethereumjs/vm';
import { Common, Hardfork, Mainnet } from '@ethereumjs/common';
import { Account, Address, hexToBytes, bytesToHex } from '@ethereumjs/util';
import { REGISTRY_ARTIFACT } from '../src/lib/contract-artifacts.ts';
import { sha256HexNode } from '../src/lib/server-crypto.ts';

interface CompiledContract {
  abi: ethers.InterfaceAbi;
  bytecode: string;
}

function compileRegistry(): CompiledContract {
  const registrySrc = fs.readFileSync(
    path.resolve(process.cwd(), 'contracts/AmaanatRegistry.sol'),
    'utf8'
  );
  const input = {
    language: 'Solidity',
    sources: { 'AmaanatRegistry.sol': { content: registrySrc } },
    settings: {
      evmVersion: 'paris',
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input))) as {
    errors?: Array<{ severity: string; formattedMessage: string }>;
    contracts?: Record<
      string,
      Record<string, { abi: ethers.InterfaceAbi; evm: { bytecode: { object: string } } }>
    >;
  };
  const fatal = (output.errors ?? []).filter((e) => e.severity === 'error');
  if (fatal.length > 0) {
    throw new Error(`Solidity compilation failed:\n${fatal.map((e) => e.formattedMessage).join('\n')}`);
  }
  return {
    abi: output.contracts!['AmaanatRegistry.sol']['AmaanatRegistry'].abi,
    bytecode: '0x' + output.contracts!['AmaanatRegistry.sol']['AmaanatRegistry'].evm.bytecode.object,
  };
}

function toAddr(hex: string): Address {
  return new Address(hexToBytes(hex as `0x${string}`));
}

class MiniEvm {
  vm!: Awaited<ReturnType<typeof createVM>>;
  timestamp = 1_750_000_000n;

  async init(funded: string[]) {
    const common = new Common({ chain: Mainnet, hardfork: Hardfork.Paris });
    this.vm = await createVM({ common });
    for (const addr of funded) {
      await this.vm.stateManager.putAccount(toAddr(addr), new Account(0n, ethers.parseEther('10')));
    }
  }

  warp(seconds: bigint) {
    this.timestamp += seconds;
  }

  private blockStub() {
    return {
      header: {
        number: 100n,
        timestamp: this.timestamp,
        gasLimit: 30_000_000n,
        difficulty: 0n,
        baseFeePerGas: 0n,
        coinbase: new Address(new Uint8Array(20)),
        prevRandao: new Uint8Array(32),
      },
    } as never;
  }

  async deploy(caller: string, compiled: CompiledContract, ctorArgs: unknown[]): Promise<string> {
    const iface = new ethers.Interface(compiled.abi);
    const encodedArgs = iface.encodeDeploy(ctorArgs).slice(2);
    const res = await this.vm.evm.runCall({
      caller: toAddr(caller),
      data: hexToBytes((compiled.bytecode + encodedArgs) as `0x${string}`),
      gasLimit: 15_000_000n,
      block: this.blockStub(),
    });
    if (res.execResult.exceptionError) {
      throw new Error(`Deploy reverted: ${res.execResult.exceptionError.error}`);
    }
    return res.createdAddress!.toString();
  }

  async call(
    caller: string,
    to: string,
    abi: ethers.InterfaceAbi,
    fn: string,
    args: unknown[] = []
  ): Promise<{ ok: boolean; decoded?: ethers.Result; errorName?: string }> {
    const iface = new ethers.Interface(abi);
    const data = iface.encodeFunctionData(fn, args);
    const res = await this.vm.evm.runCall({
      caller: toAddr(caller),
      to: toAddr(to),
      data: hexToBytes(data as `0x${string}`),
      gasLimit: 10_000_000n,
      block: this.blockStub(),
    });
    if (res.execResult.exceptionError) {
      let errorName = String(res.execResult.exceptionError.error);
      if (res.execResult.returnValue.length >= 4) {
        try {
          const parsed = iface.parseError(bytesToHex(res.execResult.returnValue));
          if (parsed) errorName = parsed.name;
        } catch {
          // keep default
        }
      }
      return { ok: false, errorName };
    }
    let decoded: ethers.Result | undefined;
    try {
      decoded = iface.decodeFunctionResult(fn, bytesToHex(res.execResult.returnValue));
    } catch {
      // void function
    }
    return { ok: true, decoded };
  }
}

describe('Item 12: Malicious guardian cannot stall recovery with conflicting proposal', () => {
  const compiled = compileRegistry();
  const adminWallet = new ethers.Wallet('0x' + '11'.repeat(32));
  const owner = new ethers.Wallet('0x' + '51'.repeat(32));
  const attacker = new ethers.Wallet('0x' + '52'.repeat(32));
  const honestNewOwner = new ethers.Wallet('0x' + '53'.repeat(32));
  const g1 = new ethers.Wallet('0x' + '61'.repeat(32));
  const g2 = new ethers.Wallet('0x' + '62'.repeat(32));
  const g3 = new ethers.Wallet('0x' + '63'.repeat(32));

  it('allows honest 2-of-3 quorum to reach timelock and recover even after malicious guardian proposes attacker first', async () => {
    const evm = new MiniEvm();
    await evm.init([
      adminWallet.address,
      owner.address,
      attacker.address,
      honestNewOwner.address,
      g1.address,
      g2.address,
      g3.address,
    ]);

    const regAddr = await evm.deploy(adminWallet.address, compiled, [
      adminWallet.address,
      7n * 86400n,
    ]);

    const commitment = '0x' + sha256HexNode('item12-record');
    const tag = '0x' + sha256HexNode('LAND_DEED');
    const seal = await evm.call(owner.address, regAddr, compiled.abi, 'sealRecord', [
      commitment,
      tag,
      [g1.address, g2.address, g3.address],
      2,
    ]);
    assert.equal(seal.ok, true);
    const recordId = seal.decoded![0] as string;

    // Malicious guardian g1 front-runs recovery with attacker address
    const malApp = await evm.call(g1.address, regAddr, compiled.abi, 'approveRecovery', [
      recordId,
      attacker.address,
    ]);
    assert.equal(malApp.ok, true);

    // Same guardian cannot double-approve the same candidate
    const dupMal = await evm.call(g1.address, regAddr, compiled.abi, 'approveRecovery', [
      recordId,
      attacker.address,
    ]);
    assert.equal(dupMal.ok, false);
    assert.equal(dupMal.errorName, 'AlreadyApproved');

    // Honest guardians g2 and g3 propose honestNewOwner — MUST NOT revert with ConflictingProposedOwner!
    const honestApp1 = await evm.call(g2.address, regAddr, compiled.abi, 'approveRecovery', [
      recordId,
      honestNewOwner.address,
    ]);
    assert.equal(
      honestApp1.ok,
      true,
      `Honest guardian g2 must not be blocked by malicious g1 proposal (got ${honestApp1.errorName})`
    );

    const honestApp2 = await evm.call(g3.address, regAddr, compiled.abi, 'approveRecovery', [
      recordId,
      honestNewOwner.address,
    ]);
    assert.equal(
      honestApp2.ok,
      true,
      `Honest guardian g3 must reach 2-of-3 quorum for honestNewOwner (got ${honestApp2.errorName})`
    );

    // Verify recovery status reflects honestNewOwner with timelock queued
    const status = await evm.call(owner.address, regAddr, compiled.abi, 'getRecoveryStatus', [
      recordId,
      0n,
    ]);
    assert.equal(status.ok, true);
    assert.equal((status.decoded![0] as string).toLowerCase(), honestNewOwner.address.toLowerCase());
    assert.ok((status.decoded![2] as bigint) > 0n, 'readyAt timelock must be set');
    assert.equal(Number(status.decoded![3]), 2, 'approvals must equal 2');

    // Immediate execution must fail due to timelock
    const earlyExec = await evm.call(g2.address, regAddr, compiled.abi, 'executeRecovery', [recordId]);
    assert.equal(earlyExec.ok, false);
    assert.equal(earlyExec.errorName, 'RecoveryTimelockActive');

    // Once queued in timelock, malicious guardian cannot overwrite with another candidate
    const postQuorumConflict = await evm.call(g1.address, regAddr, compiled.abi, 'approveRecovery', [
      recordId,
      adminWallet.address,
    ]);
    assert.equal(postQuorumConflict.ok, false);
    assert.equal(postQuorumConflict.errorName, 'ConflictingProposedOwner');

    // Warp past 2-day timelock and execute recovery -> transfers to honestNewOwner
    evm.warp(2n * 86400n + 10n);
    const exec = await evm.call(g2.address, regAddr, compiled.abi, 'executeRecovery', [recordId]);
    assert.equal(exec.ok, true, `executeRecovery failed: ${exec.errorName}`);

    const rec = await evm.call(honestNewOwner.address, regAddr, compiled.abi, 'records', [recordId]);
    assert.equal((rec.decoded![2] as string).toLowerCase(), honestNewOwner.address.toLowerCase());
  });

  it('expires an approved recovery after readyAt + recoveryTtl so guardians can replace a wrong address', async () => {
    const evm = new MiniEvm();
    await evm.init([
      adminWallet.address,
      owner.address,
      attacker.address,
      honestNewOwner.address,
      g1.address,
      g2.address,
      g3.address,
    ]);

    const ttl = 86400n;
    const regAddr = await evm.deploy(adminWallet.address, compiled, [adminWallet.address, ttl]);
    const seal = await evm.call(owner.address, regAddr, compiled.abi, 'sealRecord', [
      '0x' + sha256HexNode('item12-approved-expiry'),
      '0x' + sha256HexNode('DEED'),
      [g1.address, g2.address, g3.address],
      2,
    ]);
    assert.equal(seal.ok, true);
    const recordId = seal.decoded![0] as string;

    // Guardians accidentally approve the wrong address (attacker) and reach quorum
    assert.equal((await evm.call(g1.address, regAddr, compiled.abi, 'approveRecovery', [recordId, attacker.address])).ok, true);
    assert.equal((await evm.call(g2.address, regAddr, compiled.abi, 'approveRecovery', [recordId, attacker.address])).ok, true);

    const status = await evm.call(owner.address, regAddr, compiled.abi, 'getRecoveryStatus', [recordId, 0n]);
    const expiresAt = status.decoded![1] as bigint;
    const readyAt = status.decoded![2] as bigint;
    assert.equal(expiresAt, readyAt + ttl, 'Approved recovery must expire at readyAt + recoveryTtl');

    // Warp past timelock, still before expiresAt -> expireStaleRecovery must revert
    evm.warp(2n * 86400n + 10n);
    const tooEarlyExpire = await evm.call(g3.address, regAddr, compiled.abi, 'expireStaleRecovery', [recordId]);
    assert.equal(tooEarlyExpire.ok, false);
    assert.equal(tooEarlyExpire.errorName, 'RecoveryNotExpired');

    // Warp past expiresAt -> executeRecovery must revert with RecoveryExpired
    evm.warp(ttl);
    const lateExec = await evm.call(attacker.address, regAddr, compiled.abi, 'executeRecovery', [recordId]);
    assert.equal(lateExec.ok, false);
    assert.equal(lateExec.errorName, 'RecoveryExpired');

    // Anyone can explicitly expire the approved-but-stale recovery
    const expire = await evm.call(g3.address, regAddr, compiled.abi, 'expireStaleRecovery', [recordId]);
    assert.equal(expire.ok, true);
    const nonceAfter = await evm.call(owner.address, regAddr, compiled.abi, 'recoveryNonce', [recordId]);
    assert.equal(nonceAfter.decoded![0], 1n);

    // Separate flow: guardians approve corrected address directly after expiry -> auto-advances nonce
    assert.equal((await evm.call(g1.address, regAddr, compiled.abi, 'approveRecovery', [recordId, attacker.address])).ok, true);
    assert.equal((await evm.call(g2.address, regAddr, compiled.abi, 'approveRecovery', [recordId, attacker.address])).ok, true);
    evm.warp(2n * 86400n + ttl + 1n);
    assert.equal((await evm.call(g1.address, regAddr, compiled.abi, 'approveRecovery', [recordId, honestNewOwner.address])).ok, true);
    assert.equal((await evm.call(g2.address, regAddr, compiled.abi, 'approveRecovery', [recordId, honestNewOwner.address])).ok, true);
    evm.warp(2n * 86400n + 10n);
    const correctedExec = await evm.call(g1.address, regAddr, compiled.abi, 'executeRecovery', [recordId]);
    assert.equal(correctedExec.ok, true);
    const recAfter = await evm.call(honestNewOwner.address, regAddr, compiled.abi, 'records', [recordId]);
    assert.equal((recAfter.decoded![2] as string).toLowerCase(), honestNewOwner.address.toLowerCase());
  });

  it('keeps stale recovery expiry working when no candidate reaches threshold before TTL', async () => {
    const evm = new MiniEvm();
    await evm.init([adminWallet.address, owner.address, attacker.address, g1.address, g2.address, g3.address]);

    const regAddr = await evm.deploy(adminWallet.address, compiled, [
      adminWallet.address,
      86400n,
    ]);
    const seal = await evm.call(owner.address, regAddr, compiled.abi, 'sealRecord', [
      '0x' + sha256HexNode('item12-stale'),
      '0x' + sha256HexNode('MEDICAL'),
      [g1.address, g2.address, g3.address],
      2,
    ]);
    const recordId = seal.decoded![0] as string;

    await evm.call(g1.address, regAddr, compiled.abi, 'approveRecovery', [recordId, attacker.address]);
    evm.warp(86401n);
    const expire = await evm.call(owner.address, regAddr, compiled.abi, 'expireStaleRecovery', [recordId]);
    assert.equal(expire.ok, true);
    const nonce = await evm.call(owner.address, regAddr, compiled.abi, 'recoveryNonce', [recordId]);
    assert.equal(nonce.decoded![0], 1n);
  });

  it('keeps REGISTRY_ARTIFACT bytecode in sync with compiled AmaanatRegistry.sol', () => {
    assert.equal(REGISTRY_ARTIFACT.bytecode, compiled.bytecode);
  });
});

