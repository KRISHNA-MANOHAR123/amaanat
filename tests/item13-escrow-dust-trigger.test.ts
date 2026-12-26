

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import solc from 'solc';
import { ethers } from 'ethers';
import { createVM } from '@ethereumjs/vm';
import { Common, Hardfork, Mainnet } from '@ethereumjs/common';
import { Account, Address, hexToBytes, bytesToHex } from '@ethereumjs/util';
import { ESCROW_ARTIFACT } from '../src/lib/contract-artifacts.ts';

interface CompiledContract {
  abi: ethers.InterfaceAbi;
  bytecode: string;
}

function compileEscrow(): CompiledContract {
  const escrowSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'contracts/AmaanatReliefEscrow.sol'),
    'utf8'
  );
  const input = {
    language: 'Solidity',
    sources: { 'AmaanatReliefEscrow.sol': { content: escrowSrc } },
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
    abi: output.contracts!['AmaanatReliefEscrow.sol']['AmaanatReliefEscrow'].abi,
    bytecode:
      '0x' + output.contracts!['AmaanatReliefEscrow.sol']['AmaanatReliefEscrow'].evm.bytecode.object,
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

  async sendEth(caller: string, to: string, value: bigint): Promise<{ ok: boolean }> {
    const res = await this.vm.evm.runCall({
      caller: toAddr(caller),
      to: toAddr(to),
      data: new Uint8Array(),
      value,
      gasLimit: 2_000_000n,
      block: this.blockStub(),
    });
    return { ok: !res.execResult.exceptionError };
  }
}

describe('Item 13: AmaanatReliefEscrow rejects dust-balance relief triggers', () => {
  const compiled = compileEscrow();
  const admin = new ethers.Wallet('0x' + '11'.repeat(32));
  const oracle1 = new ethers.Wallet('0x' + '21'.repeat(32));
  const oracle2 = new ethers.Wallet('0x' + '22'.repeat(32));
  const donor = new ethers.Wallet('0x' + '31'.repeat(32));
  const ben1 = new ethers.Wallet('0x' + '41'.repeat(32));
  const ben2 = new ethers.Wallet('0x' + '42'.repeat(32));

  it('reverts trigger on dust and sub-floor balances, then triggers cleanly once funded to minimum floor', async () => {
    const evm = new MiniEvm();
    await evm.init([admin.address, oracle1.address, oracle2.address, donor.address, ben1.address, ben2.address]);

    const expiry = evm.timestamp + 7n * 86400n;
    const escrowAddr = await evm.deploy(admin.address, compiled, [
      admin.address,
      200n,
      2,
      ethers.parseEther('1'),
      expiry,
      13n,
      [oracle1.address, oracle2.address],
      [ben1.address, ben2.address],
    ]);

    // Donate 2 wei (dust: 1 wei per family)
    const dustFund = await evm.sendEth(donor.address, escrowAddr, 2n);
    assert.equal(dustFund.ok, true);

    const dl = evm.timestamp + 3600n;
    const att1 = await evm.call(oracle1.address, escrowAddr, compiled.abi, 'submitRainfallReading', [250n, dl]);
    assert.equal(att1.ok, true);

    // Oracle 2 completing quorum MUST revert with InsufficientEscrowFunds on dust balance
    const dustTrigger = await evm.call(oracle2.address, escrowAddr, compiled.abi, 'submitRainfallReading', [250n, dl]);
    assert.equal(
      dustTrigger.ok,
      false,
      'Dust balance (2 wei for 1 ETH target) MUST NOT permanently trigger relief'
    );
    assert.equal(dustTrigger.errorName, 'InsufficientEscrowFunds');

    const triggeredAfterDust = await evm.call(admin.address, escrowAddr, compiled.abi, 'disasterTriggered');
    assert.equal(triggeredAfterDust.decoded![0], false);

    // Partial balance still below 25% minimum allocation floor (0.20 ETH/family < 0.25 ETH/family)
    await evm.sendEth(donor.address, escrowAddr, ethers.parseEther('0.4'));
    const subFloorTrigger = await evm.call(oracle2.address, escrowAddr, compiled.abi, 'submitRainfallReading', [250n, dl]);
    assert.equal(subFloorTrigger.ok, false, 'Sub-floor balance must revert with InsufficientEscrowFunds');
    assert.equal(subFloorTrigger.errorName, 'InsufficientEscrowFunds');

    // Top up to 0.50 ETH total (0.25 ETH/family == 25% floor) -> triggers cleanly!
    await evm.sendEth(donor.address, escrowAddr, ethers.parseEther('0.1'));
    const okTrigger = await evm.call(oracle2.address, escrowAddr, compiled.abi, 'submitRainfallReading', [250n, dl]);
    assert.equal(okTrigger.ok, true, `Trigger at minimum viable floor should succeed (${okTrigger.errorName})`);

    const triggeredNow = await evm.call(admin.address, escrowAddr, compiled.abi, 'disasterTriggered');
    assert.equal(triggeredNow.decoded![0], true);

    const alloc = await evm.call(admin.address, escrowAddr, compiled.abi, 'allocationPerFamily');
    assert.equal(alloc.decoded![0], ethers.parseEther('0.25') + 1n);
  });

  it('keeps ESCROW_ARTIFACT bytecode in sync with compiled AmaanatReliefEscrow.sol', () => {
    assert.equal(ESCROW_ARTIFACT.bytecode, compiled.bytecode);
  });
});

