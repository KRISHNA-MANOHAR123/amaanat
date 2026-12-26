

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
    sources: {
      'AmaanatRegistry.sol': { content: registrySrc },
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
  ): Promise<{
    ok: boolean;
    decoded?: ethers.Result;
    errorName?: string;
    events: Array<{ name: string; args: ethers.Result }>;
  }> {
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
      return { ok: false, errorName, events: [] };
    }
    let decoded: ethers.Result | undefined;
    try {
      decoded = iface.decodeFunctionResult(fn, bytesToHex(res.execResult.returnValue));
    } catch {
      // void function
    }
    const events: Array<{ name: string; args: ethers.Result }> = [];
    for (const log of res.execResult.logs ?? []) {
      const topics = log[1].map((t) => bytesToHex(t));
      const logData = bytesToHex(log[2]);
      try {
        const parsed = iface.parseLog({ topics, data: logData });
        if (parsed) {
          events.push({ name: parsed.name, args: parsed.args });
        }
      } catch {
        // ignore unknown log
      }
    }
    return { ok: true, decoded, events };
  }
}

describe('Item 11: AmaanatRegistry.acceptAdmin rotates isRootPublisher', () => {
  const compiled = compileRegistry();
  const adminWallet = new ethers.Wallet('0x' + '11'.repeat(32));
  const newAdminWallet = new ethers.Wallet('0x' + '12'.repeat(32));

  it('revokes old admin root publisher role, grants it to new admin, emits RootPublisherUpdated, and handles self-transfer', async () => {
    const evm = new MiniEvm();
    await evm.init([adminWallet.address, newAdminWallet.address]);

    const regAddr = await evm.deploy(adminWallet.address, compiled, [
      adminWallet.address,
      7n * 86400n,
    ]);

    const beforeOld = await evm.call(adminWallet.address, regAddr, compiled.abi, 'isRootPublisher', [
      adminWallet.address,
    ]);
    const beforeNew = await evm.call(adminWallet.address, regAddr, compiled.abi, 'isRootPublisher', [
      newAdminWallet.address,
    ]);
    assert.equal(beforeOld.decoded![0], true);
    assert.equal(beforeNew.decoded![0], false);

    // Propose and accept admin transfer
    const prop = await evm.call(adminWallet.address, regAddr, compiled.abi, 'proposeAdmin', [
      newAdminWallet.address,
    ]);
    assert.equal(prop.ok, true);

    const accept = await evm.call(newAdminWallet.address, regAddr, compiled.abi, 'acceptAdmin');
    assert.equal(accept.ok, true);

    // Old admin must lose publisher role; new admin must gain it
    const afterOld = await evm.call(newAdminWallet.address, regAddr, compiled.abi, 'isRootPublisher', [
      adminWallet.address,
    ]);
    const afterNew = await evm.call(newAdminWallet.address, regAddr, compiled.abi, 'isRootPublisher', [
      newAdminWallet.address,
    ]);
    assert.equal(afterOld.decoded![0], false, 'Old admin must be revoked from isRootPublisher on acceptAdmin');
    assert.equal(afterNew.decoded![0], true, 'New admin must be granted isRootPublisher on acceptAdmin');

    // RootPublisherUpdated events emitted for both old (false) and new (true)
    const pubEvents = accept.events.filter((e) => e.name === 'RootPublisherUpdated');
    assert.equal(pubEvents.length, 2, 'Expected two RootPublisherUpdated events during acceptAdmin');
    assert.equal((pubEvents[0].args[0] as string).toLowerCase(), adminWallet.address.toLowerCase());
    assert.equal(pubEvents[0].args[1], false);
    assert.equal((pubEvents[1].args[0] as string).toLowerCase(), newAdminWallet.address.toLowerCase());
    assert.equal(pubEvents[1].args[1], true);

    // Old admin can no longer anchor checkpoints
    const oldAnchor = await evm.call(adminWallet.address, regAddr, compiled.abi, 'anchorCheckpoint', [
      '0x' + 'aa'.repeat(32),
      1,
    ]);
    assert.equal(oldAnchor.ok, false);
    assert.equal(oldAnchor.errorName, 'NotRootPublisher');

    // New admin can anchor checkpoints immediately
    const newAnchor = await evm.call(newAdminWallet.address, regAddr, compiled.abi, 'anchorCheckpoint', [
      '0x' + 'bb'.repeat(32),
      2,
    ]);
    assert.equal(newAnchor.ok, true, `New admin should be able to anchor checkpoint (${newAnchor.errorName})`);

    // Edge case: self-transfer keeps newAdmin as root publisher
    const selfProp = await evm.call(newAdminWallet.address, regAddr, compiled.abi, 'proposeAdmin', [
      newAdminWallet.address,
    ]);
    assert.equal(selfProp.ok, true);
    const selfAccept = await evm.call(newAdminWallet.address, regAddr, compiled.abi, 'acceptAdmin');
    assert.equal(selfAccept.ok, true);
    const stillPublisher = await evm.call(
      newAdminWallet.address,
      regAddr,
      compiled.abi,
      'isRootPublisher',
      [newAdminWallet.address]
    );
    assert.equal(stillPublisher.decoded![0], true, 'Self-transfer must keep isRootPublisher[admin] == true');
  });

  it('keeps REGISTRY_ARTIFACT bytecode in sync with compiled AmaanatRegistry.sol', () => {
    assert.equal(
      REGISTRY_ARTIFACT.bytecode,
      compiled.bytecode,
      'src/lib/contract-artifacts.ts REGISTRY_ARTIFACT must be regenerated from contracts/AmaanatRegistry.sol'
    );
  });
});

