/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Precompiled Solidity artifacts generated with solc 0.8.24+commit.e11b9ed9.Emscripten.clang (evmVersion: paris, optimizer: 200 runs).
 */
import type { InterfaceAbi } from 'ethers';

export interface CompiledContractArtifact {
  abi: Array<Record<string, unknown> & { type: string; name?: string }> & InterfaceAbi;
  bytecode: `0x${string}`;
}

export const REGISTRY_ARTIFACT: CompiledContractArtifact = {
  abi: [
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "initialAdmin",
        "type": "address"
      },
      {
        "internalType": "uint64",
        "name": "_recoveryTtl",
        "type": "uint64"
      }
    ],
    "stateMutability": "nonpayable",
    "type": "constructor"
  },
  {
    "inputs": [],
    "name": "AlreadyApproved",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "AlreadyExecuted",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "AlreadySealed",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ConflictingProposedOwner",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ContractPaused",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "DuplicateGuardian",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "DuplicateMerkleRoot",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "InvalidCommitment",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "InvalidGuardianConfig",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "InvalidLeafCount",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "InvalidMerkleRoot",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotAdmin",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotGuardian",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotOwner",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotPendingAdmin",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotRootPublisher",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "RecordAlreadyRevoked",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "RecordNotFound",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "RecoveryExpired",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "RecoveryNotExpired",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "RecoveryNotReady",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "RecoveryTimelockActive",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ZeroAddress",
    "type": "error"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "currentAdmin",
        "type": "address"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "proposedAdmin",
        "type": "address"
      }
    ],
    "name": "AdminProposed",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "previousAdmin",
        "type": "address"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "newAdmin",
        "type": "address"
      }
    ],
    "name": "AdminTransferred",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "uint256",
        "name": "epoch",
        "type": "uint256"
      },
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "root",
        "type": "bytes32"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "publisher",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "uint32",
        "name": "leafCount",
        "type": "uint32"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "timestamp",
        "type": "uint256"
      }
    ],
    "name": "MerkleRootAnchored",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      },
      {
        "indexed": true,
        "internalType": "uint256",
        "name": "nonce",
        "type": "uint256"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "newOwner",
        "type": "address"
      }
    ],
    "name": "OwnershipRecovered",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": false,
        "internalType": "bool",
        "name": "paused",
        "type": "bool"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "account",
        "type": "address"
      }
    ],
    "name": "PausedStateChanged",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      },
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "commitment",
        "type": "bytes32"
      },
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "categoryTag",
        "type": "bytes32"
      },
      {
        "indexed": false,
        "internalType": "address",
        "name": "owner",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "uint64",
        "name": "sealedAt",
        "type": "uint64"
      }
    ],
    "name": "RecordSealed",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "oldRecordId",
        "type": "bytes32"
      },
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "newRecordId",
        "type": "bytes32"
      },
      {
        "indexed": false,
        "internalType": "bytes32",
        "name": "newCommitment",
        "type": "bytes32"
      }
    ],
    "name": "RecordSuperseded",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      },
      {
        "indexed": true,
        "internalType": "uint256",
        "name": "nonce",
        "type": "uint256"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "guardian",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "address",
        "name": "proposedOwner",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "uint64",
        "name": "expiresAt",
        "type": "uint64"
      }
    ],
    "name": "RecoveryApproved",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      },
      {
        "indexed": true,
        "internalType": "uint256",
        "name": "nonce",
        "type": "uint256"
      }
    ],
    "name": "RecoveryCancelled",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      },
      {
        "indexed": true,
        "internalType": "uint256",
        "name": "expiredNonce",
        "type": "uint256"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "newNonce",
        "type": "uint256"
      }
    ],
    "name": "RecoveryExpiredReset",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      },
      {
        "indexed": true,
        "internalType": "uint256",
        "name": "nonce",
        "type": "uint256"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "proposedOwner",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "uint64",
        "name": "readyAt",
        "type": "uint64"
      }
    ],
    "name": "RecoveryThresholdReached",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "publisher",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "bool",
        "name": "authorized",
        "type": "bool"
      }
    ],
    "name": "RootPublisherUpdated",
    "type": "event"
  },
  {
    "inputs": [],
    "name": "DEFAULT_RECOVERY_TTL",
    "outputs": [
      {
        "internalType": "uint64",
        "name": "",
        "type": "uint64"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "MERKLE_SPEC_VERSION",
    "outputs": [
      {
        "internalType": "uint8",
        "name": "",
        "type": "uint8"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "RECOVERY_TIMELOCK",
    "outputs": [
      {
        "internalType": "uint64",
        "name": "",
        "type": "uint64"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "acceptAdmin",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "admin",
    "outputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "root",
        "type": "bytes32"
      },
      {
        "internalType": "uint32",
        "name": "leafCount",
        "type": "uint32"
      }
    ],
    "name": "anchorCheckpoint",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "root",
        "type": "bytes32"
      }
    ],
    "name": "anchorMerkleRoot",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      },
      {
        "internalType": "address",
        "name": "proposedOwner",
        "type": "address"
      }
    ],
    "name": "approveRecovery",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      }
    ],
    "name": "cancelRecovery",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "name": "checkpoints",
    "outputs": [
      {
        "internalType": "bytes32",
        "name": "root",
        "type": "bytes32"
      },
      {
        "internalType": "address",
        "name": "publisher",
        "type": "address"
      },
      {
        "internalType": "uint64",
        "name": "anchoredAt",
        "type": "uint64"
      },
      {
        "internalType": "uint32",
        "name": "leafCount",
        "type": "uint32"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "initialOwner",
        "type": "address"
      },
      {
        "internalType": "bytes32",
        "name": "commitment",
        "type": "bytes32"
      }
    ],
    "name": "computeRecordId",
    "outputs": [
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      }
    ],
    "stateMutability": "pure",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      }
    ],
    "name": "executeRecovery",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      }
    ],
    "name": "expireStaleRecovery",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "uint256",
        "name": "epoch",
        "type": "uint256"
      }
    ],
    "name": "getCheckpoint",
    "outputs": [
      {
        "internalType": "bytes32",
        "name": "root",
        "type": "bytes32"
      },
      {
        "internalType": "address",
        "name": "publisher",
        "type": "address"
      },
      {
        "internalType": "uint64",
        "name": "anchoredAt",
        "type": "uint64"
      },
      {
        "internalType": "uint32",
        "name": "leafCount",
        "type": "uint32"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      },
      {
        "internalType": "uint256",
        "name": "nonce",
        "type": "uint256"
      }
    ],
    "name": "getRecoveryStatus",
    "outputs": [
      {
        "internalType": "address",
        "name": "proposedOwner",
        "type": "address"
      },
      {
        "internalType": "uint64",
        "name": "expiresAt",
        "type": "uint64"
      },
      {
        "internalType": "uint64",
        "name": "readyAt",
        "type": "uint64"
      },
      {
        "internalType": "uint8",
        "name": "approvals",
        "type": "uint8"
      },
      {
        "internalType": "bool",
        "name": "executed",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      },
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "name": "guardiansOf",
    "outputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      },
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "name": "isGuardianOf",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "name": "isRootPublisher",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "name": "merkleRoots",
    "outputs": [
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "paused",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "pendingAdmin",
    "outputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "newAdmin",
        "type": "address"
      }
    ],
    "name": "proposeAdmin",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      }
    ],
    "name": "records",
    "outputs": [
      {
        "internalType": "bytes32",
        "name": "commitment",
        "type": "bytes32"
      },
      {
        "internalType": "bytes32",
        "name": "categoryTag",
        "type": "bytes32"
      },
      {
        "internalType": "address",
        "name": "owner",
        "type": "address"
      },
      {
        "internalType": "uint64",
        "name": "sealedAt",
        "type": "uint64"
      },
      {
        "internalType": "uint8",
        "name": "guardianThreshold",
        "type": "uint8"
      },
      {
        "internalType": "bool",
        "name": "revoked",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      }
    ],
    "name": "recoveryNonce",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "recoveryTtl",
    "outputs": [
      {
        "internalType": "uint64",
        "name": "",
        "type": "uint64"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      }
    ],
    "name": "rootAnchored",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      }
    ],
    "name": "rootEpoch",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "commitment",
        "type": "bytes32"
      },
      {
        "internalType": "bytes32",
        "name": "categoryTag",
        "type": "bytes32"
      },
      {
        "internalType": "address[]",
        "name": "guardians",
        "type": "address[]"
      },
      {
        "internalType": "uint8",
        "name": "threshold",
        "type": "uint8"
      }
    ],
    "name": "sealRecord",
    "outputs": [
      {
        "internalType": "bytes32",
        "name": "recordId",
        "type": "bytes32"
      }
    ],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bool",
        "name": "_paused",
        "type": "bool"
      }
    ],
    "name": "setPaused",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "publisher",
        "type": "address"
      },
      {
        "internalType": "bool",
        "name": "authorized",
        "type": "bool"
      }
    ],
    "name": "setRootPublisher",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bytes32",
        "name": "oldRecordId",
        "type": "bytes32"
      },
      {
        "internalType": "bytes32",
        "name": "newCommitment",
        "type": "bytes32"
      }
    ],
    "name": "supersedeRecord",
    "outputs": [
      {
        "internalType": "bytes32",
        "name": "newRecordId",
        "type": "bytes32"
      }
    ],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "totalRoots",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "uint256",
        "name": "epoch",
        "type": "uint256"
      },
      {
        "internalType": "bytes32",
        "name": "leaf",
        "type": "bytes32"
      },
      {
        "internalType": "bytes32[]",
        "name": "siblings",
        "type": "bytes32[]"
      },
      {
        "internalType": "bool[]",
        "name": "isLeftSibling",
        "type": "bool[]"
      }
    ],
    "name": "verifyInclusion",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  }
],
  bytecode: "0x60a06040523480156200001157600080fd5b506040516200259238038062002592833981016040819052620000349162000138565b6001600160a01b0382166200005c5760405163d92e233d60e01b815260040160405180910390fd5b600280546001600160a01b0319166001600160a01b0384169081179091556000908152600460205260409020805460ff191660011790556001600160401b03811615620000aa5780620000af565b62093a805b6001600160401b03166080526040516001600160a01b038316906000907ff8ccb027dfcd135e000e9d45e6cc2d662578a8825d4c45b5e32e0adf67e79ec6908290a3604051600181526001600160a01b038316907fc068cbd594fd1c472d3166e3400e64cf1746249fcf85bda03021ecf748e1ff569060200160405180910390a250506200018d565b600080604083850312156200014c57600080fd5b82516001600160a01b03811681146200016457600080fd5b60208401519092506001600160401b03811681146200018257600080fd5b809150509250929050565b6080516123db620001b7600039600081816106320152818161176301526119f901526123db6000f3fe608060405234801561001057600080fd5b50600436106101fb5760003560e01c806367397cf81161011a578063b5af61be116100ad578063dea003901161007c578063dea00390146105f7578063e98c8f301461060a578063f4e3c7201461062d578063f6c0a20614610654578063f851a4401461066757600080fd5b8063b5af61be146105b4578063b6fce0d9146105c7578063b8a24252146105d1578063bbbde855146105e457600080fd5b80638b2b1b82116100e95780638b2b1b821461055b5780639b061c871461056e578063a5cc7a6914610581578063a9346407146105a157600080fd5b806367397cf81461050857806371c5ecb11461052257806376972d8e146105355780637abed9051461054857600080fd5b806320fc488111610192578063465441661161016157806346544166146104b65780634d9077ff146104be5780635c975abb146104e1578063631fec7f146104f557600080fd5b806320fc4881146104165780632678224714610465578063289b5fc71461049057806332bfc484146104a357600080fd5b80630e18b681116101ce5780630e18b681146103c4578063147bf6c4146103ce5780631506ac5a146103e157806316c38b3c1461040357600080fd5b806301d56a371461020057806301e64725146102b15780630223eb67146103585780630b3ebdf314610396575b600080fd5b61026861020e366004612044565b6000918252600d60209081526040808420928452919052902080546001909101546001600160a01b038216926001600160401b03600160a01b90930483169282169160ff600160401b8204811692600160481b9092041690565b604080516001600160a01b039690961686526001600160401b039485166020870152929093169184019190915260ff1660608301521515608082015260a0015b60405180910390f35b6103106102bf366004612066565b6009602052600090815260409020805460018201546002909201549091906001600160a01b038116906001600160401b03600160a01b8204169060ff600160e01b8204811691600160e81b90041686565b6040805196875260208701959095526001600160a01b03909316938501939093526001600160401b0316606084015260ff9091166080830152151560a082015260c0016102a8565b61038661036636600461209b565b600b60209081526000928352604080842090915290825290205460ff1681565b60405190151581526020016102a8565b6103b66103a4366004612066565b600c6020526000908152604090205481565b6040519081526020016102a8565b6103cc61067a565b005b6103cc6103dc3660046120c7565b6107bb565b6103eb6202a30081565b6040516001600160401b0390911681526020016102a8565b6103cc6104113660046120f9565b61085f565b610429610424366004612066565b6108e4565b604080519485526001600160a01b0390931660208501526001600160401b039091169183019190915263ffffffff1660608201526080016102a8565b600354610478906001600160a01b031681565b6040516001600160a01b0390911681526020016102a8565b61038661049e36600461215f565b61094d565b6103cc6104b13660046121e1565b610bc0565b6005546103b6565b6103866104cc3660046120c7565b60046020526000908152604090205460ff1681565b60035461038690600160a01b900460ff1681565b6103cc610503366004612066565b610c71565b610510600281565b60405160ff90911681526020016102a8565b6103b6610530366004612066565b610d3f565b6103cc610543366004612066565b610d60565b6103cc610556366004612066565b610dca565b6103cc61056936600461220b565b610fdb565b6103cc61057c366004612066565b611045565b6103b661058f366004612066565b60086020526000908152604090205481565b6103b66105af366004612244565b611175565b6104786105c2366004612044565b611452565b6103eb62093a8081565b6104296105df366004612066565b61148a565b6103b66105f23660046122b4565b6114e1565b6103cc61060536600461209b565b611529565b610386610618366004612066565b60076020526000908152604090205460ff1681565b6103eb7f000000000000000000000000000000000000000000000000000000000000000081565b6103b6610662366004612044565b611a93565b600254610478906001600160a01b031681565b6003546001600160a01b031633146106a55760405163058d9a1b60e01b815260040160405180910390fd5b60028054600380546001600160a01b03198084166001600160a01b0380841691909117909555169055166000818152600460209081526040808320805460ff191690555191825282917fc068cbd594fd1c472d3166e3400e64cf1746249fcf85bda03021ecf748e1ff56910160405180910390a2600280546001600160a01b03908116600090815260046020908152604091829020805460ff19166001908117909155935491519384529116917fc068cbd594fd1c472d3166e3400e64cf1746249fcf85bda03021ecf748e1ff56910160405180910390a26002546040516001600160a01b03918216918316907ff8ccb027dfcd135e000e9d45e6cc2d662578a8825d4c45b5e32e0adf67e79ec690600090a350565b6002546001600160a01b031633146107e657604051637bfa4b9f60e01b815260040160405180910390fd5b6001600160a01b03811661080d5760405163d92e233d60e01b815260040160405180910390fd5b600380546001600160a01b0319166001600160a01b03838116918217909255600254604051919216907ffd22260ca7b3d2a5f6332770491ab546b6235bc73909c334f5e304d2fae455b190600090a350565b6002546001600160a01b0316331461088a57604051637bfa4b9f60e01b815260040160405180910390fd5b60038054821515600160a01b0260ff60a01b1990911617905560405133907f553d0173aaf3da5fa192882a6593e57e95cbf10b294e2e1d5e60806cbeced462906108d990841515815260200190565b60405180910390a250565b6000806000806000600686815481106108ff576108ff6122de565b60009182526020909120600290910201805460019091015490976001600160a01b0382169750600160a01b82046001600160401b03169650600160e01b90910463ffffffff16945092505050565b600554600090871061096157506000610bb6565b8561096e57506000610bb6565b83821461097d57506000610bb6565b604084111561098e57506000610bb6565b604051600060208201819052602182018890529060029060410160408051601f19818403018152908290526109c2916122f4565b602060405180830381855afa1580156109df573d6000803e3d6000fd5b5050506040513d601f19601f82011682018060405250810190610a029190612323565b905060005b85811015610b9157848482818110610a2157610a216122de565b9050602002016020810190610a3691906120f9565b15610ae3576002600160f81b888884818110610a5457610a546122de565b6040516001600160f81b03199094166020858101919091520291909101356021830152506041810184905260610160408051601f1981840301815290829052610a9c916122f4565b602060405180830381855afa158015610ab9573d6000803e3d6000fd5b5050506040513d601f19601f82011682018060405250810190610adc9190612323565b9150610b89565b6002600160f81b83898985818110610afd57610afd6122de565b6040516001600160f81b0319909516602086810191909152602186019490945292909202013560418301525060610160408051601f1981840301815290829052610b46916122f4565b602060405180830381855afa158015610b63573d6000803e3d6000fd5b5050506040513d601f19601f82011682018060405250810190610b869190612323565b91505b600101610a07565b5060058881548110610ba557610ba56122de565b906000526020600020015481149150505b9695505050505050565b6002546001600160a01b03163314610beb57604051637bfa4b9f60e01b815260040160405180910390fd5b6001600160a01b038216610c125760405163d92e233d60e01b815260040160405180910390fd5b6001600160a01b038216600081815260046020908152604091829020805460ff191685151590811790915591519182527fc068cbd594fd1c472d3166e3400e64cf1746249fcf85bda03021ecf748e1ff56910160405180910390a25050565b600081815260096020526040812060028101549091600160a01b9091046001600160401b03169003610cb657604051633e07f1a160e01b815260040160405180910390fd5b60028101546001600160a01b03163314610ce3576040516330cd747160e01b815260040160405180910390fd5b6000828152600c6020526040902054610cfd816001612352565b6000848152600c6020526040808220929092559051829185917fa5fd57cf02ac3cf85081bf92afa0a96f60b419c0fac7dc9b57d0092bee4fc9a49190a3505050565b60058181548110610d4f57600080fd5b600091825260209091200154905081565b3360009081526004602052604090205460ff16610d8f5760405162018d4760e01b815260040160405180910390fd5b600354600160a01b900460ff1615610dba5760405163ab35696f60e01b815260040160405180910390fd5b610dc78160006001611e4e565b50565b600081815260096020526040812060028101549091600160a01b9091046001600160401b03169003610e0f57604051633e07f1a160e01b815260040160405180910390fd5b6002810154600160e81b900460ff1615610e3c576040516307c791ab60e01b815260040160405180910390fd5b6000828152600c6020908152604080832054600d83528184208185529092529091206001810154600160481b900460ff1615610e8b57604051630dc1019760e01b815260040160405180910390fd5b60018101546001600160401b03161580610ec2575060028301546001820154600160e01b90910460ff908116600160401b90920416105b15610ee057604051637c57798b60e11b815260040160405180910390fd5b60018101546001600160401b0316421015610f0e57604051631069b00360e11b815260040160405180910390fd5b8054600160a01b90046001600160401b0316421115610f405760405163d3c92b0d60e01b815260040160405180910390fd5b6001818101805469ff0000000000000000001916600160481b17905581546002850180546001600160a01b0319166001600160a01b03909216919091179055610f8a908390612352565b6000858152600c602052604080822092909255825491516001600160a01b0390921691849187917f9c6559d186174ea3076983234bb0e4c4c4a0dbe4fcad47dd8881ccb9e40383089190a450505050565b3360009081526004602052604090205460ff1661100a5760405162018d4760e01b815260040160405180910390fd5b600354600160a01b900460ff16156110355760405163ab35696f60e01b815260040160405180910390fd5b61104182826000611e4e565b5050565b600081815260096020526040812060028101549091600160a01b9091046001600160401b0316900361108a57604051633e07f1a160e01b815260040160405180910390fd5b6000828152600c6020908152604080832054600d83528184208185529092529091206001810154600160481b900460ff16806110d557508054600160a01b90046001600160401b0316155b806110f157508054600160a01b90046001600160401b03164211155b1561110f57604051637529a85160e11b815260040160405180910390fd5b600061111c836001612352565b6000868152600c60205260409081902082905551909150839086907f7d47d6f9b2f95b4872e379c421cb52bd4b2f0a772519a3c66a4edb84fcd81914906111669085815260200190565b60405180910390a35050505050565b600354600090600160a01b900460ff16156111a35760405163ab35696f60e01b815260040160405180910390fd5b856111c157604051636033c4fd60e11b815260040160405180910390fd5b6111cb33876114e1565b600081815260096020526040902060020154909150600160a01b90046001600160401b03161561120e57604051630108cc4760e61b815260040160405180910390fd5b60ff8216831080611220575060ff8216155b8061122b5750600583115b1561124957604051637623bd5d60e01b815260040160405180910390fd5b60005b8381101561134e576000858583818110611268576112686122de565b905060200201602081019061127d91906120c7565b90506001600160a01b0381166112a65760405163d92e233d60e01b815260040160405180910390fd5b6000838152600b602090815260408083206001600160a01b038516845290915290205460ff16156112ea57604051636f3bdabb60e01b815260040160405180910390fd5b6000838152600b602090815260408083206001600160a01b03909416808452938252808320805460ff19166001908117909155868452600a835290832080548083018255908452919092200180546001600160a01b0319169092179091550161124c565b506040805160c0810182528781526020808201888152338385018181526001600160401b034281166060870181815260ff8b811660808a01908152600060a08b018181528d825260098b52908c90209a518b55975160018b01559451600290990180549251955197511515600160e81b0260ff60e81b1998909216600160e01b029790971661ffff60e01b1995909416600160a01b026001600160e01b03199092166001600160a01b0390991698909817179290921617949094179091558351908152908101919091528691889184917ffa9dd6844f6f522f80e44f61c025c0c206890a369b3d620d2b1458ba4b1a1d22910160405180910390a495945050505050565b600a602052816000526040600020818154811061146e57600080fd5b6000918252602090912001546001600160a01b03169150829050565b6006818154811061149a57600080fd5b6000918252602090912060029091020180546001909101549091506001600160a01b03811690600160a01b81046001600160401b031690600160e01b900463ffffffff1684565b6040516bffffffffffffffffffffffff19606084901b166020820152603481018290526000906054016040516020818303038152906040528051906020012090505b92915050565b6001600160a01b0381166115505760405163d92e233d60e01b815260040160405180910390fd5b600082815260096020526040812060028101549091600160a01b9091046001600160401b0316900361159557604051633e07f1a160e01b815260040160405180910390fd5b6002810154600160e81b900460ff16156115c2576040516307c791ab60e01b815260040160405180910390fd5b6000838152600b6020908152604080832033845290915290205460ff166115fc576040516377b6878160e11b815260040160405180910390fd5b6000838152600c6020908152604080832054600d83528184208185529092529091206001810154600160481b900460ff161561164b57604051630dc1019760e01b815260040160405180910390fd5b8054600160a01b90046001600160401b03161580159061167b57508054600160a01b90046001600160401b031642115b156116fe57600061168d836001612352565b6000878152600c60205260409081902082905551909150839087907f7d47d6f9b2f95b4872e379c421cb52bd4b2f0a772519a3c66a4edb84fcd81914906116d79085815260200190565b60405180910390a36000868152600d60209081526040808320848452909152902090925090505b60018101546001600160401b031615801590611727575080546001600160a01b03858116911614155b156117455760405163036e7c6760e61b815260040160405180910390fd5b8054600160a01b90046001600160401b03166000036117b0576117887f000000000000000000000000000000000000000000000000000000000000000042612365565b81546001600160401b0391909116600160a01b0267ffffffffffffffff60a01b199091161781555b600085815260016020908152604080832085845282528083206001600160a01b0388168452825280832033845290915290205460ff16156118045760405163080fc0bd60e11b815260040160405180910390fd5b600085815260016020818152604080842086855282528084206001600160a01b0389168086529083528185203386528352818520805460ff191685179055898552848352818520878652835281852090855290915282205461186b9160ff9091169061238c565b60008781526020818152604080832087845282528083206001600160a01b038a1684529091529020805460ff191660ff8381169182179092556001850154929350600160401b9092041610806118cd575060018201546001600160401b031615155b156119065781546001600160a01b0319166001600160a01b03861617825560018201805460ff60401b1916600160401b60ff8416021790555b8154604080516001600160a01b0388168152600160a01b9092046001600160401b031660208301523391859189917ffc8268e6106cbf81af7c6c0952c4fb0376259245cf8d52d7c6f8c2b669d2f2a4910160405180910390a4600284015460ff600160e01b90910481169082161080159061198c575060018201546001600160401b0316155b15611a8b5781546001600160a01b0319166001600160a01b03861617825560018201805460ff60401b1916600160401b60ff8416021790556119d16202a30042612365565b60018301805467ffffffffffffffff19166001600160401b03929092169182179055611a1e907f000000000000000000000000000000000000000000000000000000000000000090612365565b825467ffffffffffffffff60a01b1916600160a01b6001600160401b03928316021783556001830154604051911681526001600160a01b03861690849088907fba3c264ceed529ca0c303ee2f12158dcbcf8992296f46616788007b42c30d1939060200160405180910390a45b505050505050565b600354600090600160a01b900460ff1615611ac15760405163ab35696f60e01b815260040160405180910390fd5b81611adf57604051636033c4fd60e11b815260040160405180910390fd5b600083815260096020526040812060028101549091600160a01b9091046001600160401b03169003611b2457604051633e07f1a160e01b815260040160405180910390fd5b60028101546001600160a01b03163314611b51576040516330cd747160e01b815260040160405180910390fd5b6002810154600160e81b900460ff1615611b7e576040516307c791ab60e01b815260040160405180910390fd5b80548303611b9f57604051636033c4fd60e11b815260040160405180910390fd5b611ba933846114e1565b600081815260096020526040902060020154909250600160a01b90046001600160401b031615611bec57604051630108cc4760e61b815260040160405180910390fd5b60028101805460ff60e81b1916600160e81b1790556000848152600a60205260408120905b8154811015611ca1576000828281548110611c2e57611c2e6122de565b6000918252602080832090910154878352600b825260408084206001600160a01b03909216808552918352808420805460ff19166001908117909155898552600a8452908420805480830182559085529290932090910180546001600160a01b0319169091179055919091019050611c11565b506040518060c0016040528085815260200183600101548152602001336001600160a01b03168152602001426001600160401b0316815260200183600201601c9054906101000a900460ff1660ff1681526020016000151581525060096000858152602001908152602001600020600082015181600001556020820151816001015560408201518160020160006101000a8154816001600160a01b0302191690836001600160a01b0316021790555060608201518160020160146101000a8154816001600160401b0302191690836001600160401b03160217905550608082015181600201601c6101000a81548160ff021916908360ff16021790555060a082015181600201601d6101000a81548160ff02191690831515021790555090505082857fb87cef4e02a07feced7e3b804f7f97303f2fdd591acd27bbcd51e8c7ed0be31786604051611df491815260200190565b60405180910390a36001820154604080513381526001600160401b0342166020820152869186917ffa9dd6844f6f522f80e44f61c025c0c206890a369b3d620d2b1458ba4b1a1d22910160405180910390a4505092915050565b82611e6c57604051639dd854d360e01b815260040160405180910390fd5b60008381526007602052604090205460ff1615611e9c57604051630f8bd9c960e31b815260040160405180910390fd5b80158015611eae575063ffffffff8216155b15611ecc57604051633438704d60e01b815260040160405180910390fd5b6005805460018082019092557f036b6384b5eca791c62761152d0c79bb0604c104a5fb6f4eb0703f3154bb3db0810185905560408051608081018252868152336020808301828152426001600160401b0381811686880190815263ffffffff8c81166060890181815260068054808f01825560009182529a517ff652222313e28459528d920b65115c16c04f3efc82aaedc97be59f3f377c0d3f6002909c029b8c015596517ff652222313e28459528d920b65115c16c04f3efc82aaedc97be59f3f377c0d40909a018054945191516001600160a01b03909b166001600160e01b031990951694909417600160a01b9190951602939093176001600160e01b0316600160e01b9890911697909702969096179095558a825260078352858220805460ff1916909817909755600882528490208590558351928352820194909452919291869184917fe2998020fe61feafc029a19af4d97ae462a3c1b2f6c6bf6625a5a840c6d145aa910160405180910390a450505050565b6000806040838503121561205757600080fd5b50508035926020909101359150565b60006020828403121561207857600080fd5b5035919050565b80356001600160a01b038116811461209657600080fd5b919050565b600080604083850312156120ae57600080fd5b823591506120be6020840161207f565b90509250929050565b6000602082840312156120d957600080fd5b6120e28261207f565b9392505050565b8035801515811461209657600080fd5b60006020828403121561210b57600080fd5b6120e2826120e9565b60008083601f84011261212657600080fd5b5081356001600160401b0381111561213d57600080fd5b6020830191508360208260051b850101111561215857600080fd5b9250929050565b6000806000806000806080878903121561217857600080fd5b863595506020870135945060408701356001600160401b038082111561219d57600080fd5b6121a98a838b01612114565b909650945060608901359150808211156121c257600080fd5b506121cf89828a01612114565b979a9699509497509295939492505050565b600080604083850312156121f457600080fd5b6121fd8361207f565b91506120be602084016120e9565b6000806040838503121561221e57600080fd5b82359150602083013563ffffffff8116811461223957600080fd5b809150509250929050565b60008060008060006080868803121561225c57600080fd5b853594506020860135935060408601356001600160401b0381111561228057600080fd5b61228c88828901612114565b909450925050606086013560ff811681146122a657600080fd5b809150509295509295909350565b600080604083850312156122c757600080fd5b6122d08361207f565b946020939093013593505050565b634e487b7160e01b600052603260045260246000fd5b6000825160005b8181101561231557602081860181015185830152016122fb565b506000920191825250919050565b60006020828403121561233557600080fd5b5051919050565b634e487b7160e01b600052601160045260246000fd5b808201808211156115235761152361233c565b6001600160401b038181168382160190808211156123855761238561233c565b5092915050565b60ff81811683821601908111156115235761152361233c56fea2646970667358221220d4b99db7991e639699e5a1acf1c9ccea48f6a03c7c469543267f16c8969b072564736f6c63430008180033",
};

export const ESCROW_ARTIFACT: CompiledContractArtifact = {
  abi: [
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "_admin",
        "type": "address"
      },
      {
        "internalType": "uint256",
        "name": "_thresholdMm",
        "type": "uint256"
      },
      {
        "internalType": "uint8",
        "name": "_requiredOracles",
        "type": "uint8"
      },
      {
        "internalType": "uint256",
        "name": "_payoutPerFamily",
        "type": "uint256"
      },
      {
        "internalType": "uint64",
        "name": "_expiryTimestamp",
        "type": "uint64"
      },
      {
        "internalType": "uint256",
        "name": "_roundId",
        "type": "uint256"
      },
      {
        "internalType": "address[]",
        "name": "_oracles",
        "type": "address[]"
      },
      {
        "internalType": "address[]",
        "name": "_beneficiaries",
        "type": "address[]"
      }
    ],
    "stateMutability": "nonpayable",
    "type": "constructor"
  },
  {
    "inputs": [],
    "name": "AlreadyAttested",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "AlreadyClaimed",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "AlreadyTriggered",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "AttestationExpired",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "AttestationReplayed",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ClaimWindowClosed",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ClaimWindowStillOpen",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ContractPaused",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "DuplicateBeneficiary",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "DuplicateOracle",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "InsufficientEscrowFunds",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "InvalidExpiry",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "InvalidSignature",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "InvalidThreshold",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NoContribution",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotAdmin",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotBeneficiary",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotExpired",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotOracle",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotPendingAdmin",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NotTriggered",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "NothingToClaim",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ReentrancyBlocked",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ThresholdNotMet",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "TransferFailed",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ZeroAddress",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "ZeroValue",
    "type": "error"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "currentAdmin",
        "type": "address"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "proposedAdmin",
        "type": "address"
      }
    ],
    "name": "AdminProposed",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "previousAdmin",
        "type": "address"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "newAdmin",
        "type": "address"
      }
    ],
    "name": "AdminTransferred",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "donor",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "amount",
        "type": "uint256"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "totalDonations",
        "type": "uint256"
      }
    ],
    "name": "DonationReceived",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "donor",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "amount",
        "type": "uint256"
      }
    ],
    "name": "DonorRefunded",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "oracle",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "rainfallMm",
        "type": "uint256"
      },
      {
        "indexed": false,
        "internalType": "uint64",
        "name": "deadline",
        "type": "uint64"
      },
      {
        "indexed": false,
        "internalType": "uint8",
        "name": "currentQuorum",
        "type": "uint8"
      }
    ],
    "name": "OracleAttested",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": false,
        "internalType": "bool",
        "name": "paused",
        "type": "bool"
      },
      {
        "indexed": true,
        "internalType": "address",
        "name": "account",
        "type": "address"
      }
    ],
    "name": "PausedStateChanged",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "beneficiary",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "amount",
        "type": "uint256"
      }
    ],
    "name": "PayoutClaimed",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "timestamp",
        "type": "uint256"
      },
      {
        "indexed": false,
        "internalType": "uint8",
        "name": "quorumReached",
        "type": "uint8"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "allocationPerFamily",
        "type": "uint256"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "totalReserved",
        "type": "uint256"
      },
      {
        "indexed": false,
        "internalType": "uint64",
        "name": "claimDeadline",
        "type": "uint64"
      }
    ],
    "name": "ReliefTriggered",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "internalType": "address",
        "name": "donor",
        "type": "address"
      },
      {
        "indexed": false,
        "internalType": "uint256",
        "name": "amount",
        "type": "uint256"
      }
    ],
    "name": "UnclaimedFundsSwept",
    "type": "event"
  },
  {
    "inputs": [],
    "name": "CLAIM_WINDOW",
    "outputs": [
      {
        "internalType": "uint64",
        "name": "",
        "type": "uint64"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "acceptAdmin",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "admin",
    "outputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "allocationPerFamily",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "attestationCount",
    "outputs": [
      {
        "internalType": "uint8",
        "name": "",
        "type": "uint8"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "name": "beneficiaries",
    "outputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "beneficiaryCount",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "claimDeadline",
    "outputs": [
      {
        "internalType": "uint64",
        "name": "",
        "type": "uint64"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "claimPayout",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "beneficiary",
        "type": "address"
      }
    ],
    "name": "claimableAmount",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "disasterTriggered",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "name": "donorContribution",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "expiryTimestamp",
    "outputs": [
      {
        "internalType": "uint64",
        "name": "",
        "type": "uint64"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "getAccountingSummary",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "_totalDonations",
        "type": "uint256"
      },
      {
        "internalType": "uint256",
        "name": "_totalReserved",
        "type": "uint256"
      },
      {
        "internalType": "uint256",
        "name": "_totalClaimed",
        "type": "uint256"
      },
      {
        "internalType": "uint256",
        "name": "_totalRefunded",
        "type": "uint256"
      },
      {
        "internalType": "uint256",
        "name": "_contractBalance",
        "type": "uint256"
      },
      {
        "internalType": "uint256",
        "name": "_unreservedBalance",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "uint256",
        "name": "rainfallMm",
        "type": "uint256"
      },
      {
        "internalType": "uint64",
        "name": "deadline",
        "type": "uint64"
      }
    ],
    "name": "getAttestationDigest",
    "outputs": [
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "getBeneficiaries",
    "outputs": [
      {
        "internalType": "address[]",
        "name": "",
        "type": "address[]"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "getOracles",
    "outputs": [
      {
        "internalType": "address[]",
        "name": "",
        "type": "address[]"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "name": "hasAttestedThreshold",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "name": "hasClaimed",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "name": "isBeneficiary",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "name": "isOracle",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "name": "latestReadingMm",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "oracleCount",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "name": "oracles",
    "outputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "paused",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "payoutPerFamily",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "pendingAdmin",
    "outputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "newAdmin",
        "type": "address"
      }
    ],
    "name": "proposeAdmin",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "refundAfterExpiry",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "refundUnclaimedAfterClaimDeadline",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "requiredOracles",
    "outputs": [
      {
        "internalType": "uint8",
        "name": "",
        "type": "uint8"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "roundId",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "bool",
        "name": "_paused",
        "type": "bool"
      }
    ],
    "name": "setPaused",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "uint256",
        "name": "rainfallMm",
        "type": "uint256"
      },
      {
        "internalType": "uint64",
        "name": "deadline",
        "type": "uint64"
      }
    ],
    "name": "submitRainfallReading",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "uint256",
        "name": "rainfallMm",
        "type": "uint256"
      },
      {
        "internalType": "uint64",
        "name": "deadline",
        "type": "uint64"
      },
      {
        "internalType": "bytes",
        "name": "signature",
        "type": "bytes"
      }
    ],
    "name": "submitSignedAttestation",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "sweepPoolSnapshotted",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "thresholdMm",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "totalClaimed",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "totalDonations",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "totalRefunded",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "totalReserved",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "unclaimedSweepPool",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      },
      {
        "internalType": "bytes32",
        "name": "",
        "type": "bytes32"
      }
    ],
    "name": "usedAttestationDigest",
    "outputs": [
      {
        "internalType": "bool",
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "stateMutability": "payable",
    "type": "receive"
  }
],
  bytecode: '0x6101206040523480156200001257600080fd5b50604051620024603803806200246083398101604081905262000035916200051e565b6001600160a01b0388166200005d5760405163d92e233d60e01b815260040160405180910390fd5b866000036200007f5760405163aabd5a0960e01b815260040160405180910390fd5b84600003620000a157604051637c946ed760e01b815260040160405180910390fd5b42846001600160401b031611620000ca5760405162d36c8560e81b815260040160405180910390fd5b8560ff16825110158015620000e2575060008660ff16115b620001295760405162461bcd60e51b8152602060048201526012602482015271125b9d985b1a59081bdc9858db19481cd95d60721b60448201526064015b60405180910390fd5b600081511180156200013e57506101f4815111155b6200018c5760405162461bcd60e51b815260206004820152601860248201527f496e76616c69642062656e6566696369617279206c6973740000000000000000604482015260640162000120565b600080546001600160a01b0319166001600160a01b038a16178155608088905260ff871660a05260c08690526001600160401b03851660e0526101008490525b8251811015620002d3576000838281518110620001ed57620001ed620005e6565b6020026020010151905060006001600160a01b0316816001600160a01b0316036200022b5760405163d92e233d60e01b815260040160405180910390fd5b6001600160a01b03811660009081526004602052604090205460ff16156200026657604051635410d6e760e11b815260040160405180910390fd5b6001600160a01b03166000818152600460205260408120805460ff1916600190811790915560028054808301825592527f405787fa12a823e0f2b7631cc41b3ba8828b3321ca811111fa75cd3aa3bb5ace90910180546001600160a01b03191690921790915501620001cc565b5060005b8151811015620003de576000828281518110620002f857620002f8620005e6565b6020026020010151905060006001600160a01b0316816001600160a01b031603620003365760405163d92e233d60e01b815260040160405180910390fd5b6001600160a01b03811660009081526005602052604090205460ff16156200037157604051631abd4ef760e21b815260040160405180910390fd5b6001600160a01b03166000818152600560205260408120805460ff1916600190811790915560038054808301825592527fc2575a0e9e593c00f959f8c92f12db2869c3395a3b0502d05e2516446f71f85b90910180546001600160a01b03191690921790915501620002d7565b506040516001600160a01b038916906000907ff8ccb027dfcd135e000e9d45e6cc2d662578a8825d4c45b5e32e0adf67e79ec6908290a35050505050505050620005fc565b80516001600160a01b03811681146200043b57600080fd5b919050565b80516001600160401b03811681146200043b57600080fd5b634e487b7160e01b600052604160045260246000fd5b600082601f8301126200048057600080fd5b815160206001600160401b03808311156200049f576200049f62000458565b8260051b604051601f19603f83011681018181108482111715620004c757620004c762000458565b6040529384526020818701810194908101925087851115620004e857600080fd5b6020870191505b848210156200051357620005038262000423565b83529183019190830190620004ef565b979650505050505050565b600080600080600080600080610100898b0312156200053c57600080fd5b620005478962000423565b975060208901519650604089015160ff811681146200056557600080fd5b60608a015190965094506200057d60808a0162000440565b60a08a015160c08b015191955093506001600160401b0380821115620005a257600080fd5b620005b08c838d016200046e565b935060e08b0151915080821115620005c757600080fd5b50620005d68b828c016200046e565b9150509295985092959890939650565b634e487b7160e01b600052603260045260246000fd5b60805160a05160c05160e05161010051611de062000680600039600081816106ae01526115c90152600081816102ba015281816107d70152818161144b0152611651015260008181610938015281816119ed01528181611a1a0152611a4b01526000818161056301526117da015260008181610413015261169a0152611de06000f3fe6080604052600436106102605760003560e01c8063913b722c11610144578063cebda328116100b6578063e88499a91161007a578063e88499a914610911578063e983e02514610926578063ea44ea801461095a578063efeb5e581461096f578063f77cadf11461098f578063f851a440146109af57600080fd5b8063cebda32814610867578063d54ad2a1146108a2578063d9082962146108b8578063db07d10c146108ce578063de2ed893146108fb57600080fd5b8063a3f5914711610108578063a3f5914714610765578063a97e5c9314610795578063ade6e2aa146107c5578063ae4769f4146107f9578063af33ccfd1461080f578063c71b0e1c1461085157600080fd5b8063913b722c146106d05780639d19b226146106e55780639f34fc8014610715578063a098cef61461072c578063a15b93211461074b57600080fd5b806346f54f49116101dd578063734b2a7c116101a1578063734b2a7c1461060c57806373b2e80e146106215780638672a992146106515780638988504914610667578063898923a9146106875780638cd221c91461069c57600080fd5b806346f54f49146105515780635477592a146105975780635b69a7d8146105b75780635c975abb146105d7578063613d8fcc146105f757600080fd5b806329c3fcca1161022457806329c3fcca146104805780633022c6d8146104ad57806337a4c418146104d75780633ba86c44146104f757806340884c521461052f57600080fd5b80630e18b681146103aa578063147bf6c4146103c157806316c38b3c146103e15780631779a5cb14610401578063267822471461044857600080fd5b366103a55760135462010000900460ff161561028f5760405163ab35696f60e01b815260040160405180910390fd5b601354610100900460ff16156102b8576040516346b8055b60e11b815260040160405180910390fd5b7f00000000000000000000000000000000000000000000000000000000000000006001600160401b031642106103015760405163716dcc3960e01b815260040160405180910390fd5b3460000361032257604051637c946ed760e01b815260040160405180910390fd5b3360009081526009602052604081208054349290610341908490611b52565b9250508190555034600f600082825461035a9190611b52565b9091555050600f5460405133917f4b0304ab2f313234b1cea012339c8f8c3bf2c8bb357d81a579cfdb35d2e3d0309161039b91348252602082015260400190565b60405180910390a2005b600080fd5b3480156103b657600080fd5b506103bf6109cf565b005b3480156103cd57600080fd5b506103bf6103dc366004611b81565b610a54565b3480156103ed57600080fd5b506103bf6103fc366004611ba3565b610af7565b34801561040d57600080fd5b506104357f000000000000000000000000000000000000000000000000000000000000000081565b6040519081526020015b60405180910390f35b34801561045457600080fd5b50600154610468906001600160a01b031681565b6040516001600160a01b03909116815260200161043f565b34801561048c57600080fd5b5061043561049b366004611b81565b60096020526000908152604090205481565b3480156104b957600080fd5b50600e546104c79060ff1681565b604051901515815260200161043f565b3480156104e357600080fd5b506103bf6104f2366004611bdc565b610b7a565b34801561050357600080fd5b50600c54610517906001600160401b031681565b6040516001600160401b03909116815260200161043f565b34801561053b57600080fd5b50610544610c57565b60405161043f9190611c08565b34801561055d57600080fd5b506105857f000000000000000000000000000000000000000000000000000000000000000081565b60405160ff909116815260200161043f565b3480156105a357600080fd5b506103bf6105b2366004611c55565b610cb9565b3480156105c357600080fd5b506104686105d2366004611cdb565b610e34565b3480156105e357600080fd5b506013546104c79062010000900460ff1681565b34801561060357600080fd5b50600254610435565b34801561061857600080fd5b50600354610435565b34801561062d57600080fd5b506104c761063c366004611b81565b600a6020526000908152604090205460ff1681565b34801561065d57600080fd5b50610435600b5481565b34801561067357600080fd5b50610435610682366004611b81565b610e5e565b34801561069357600080fd5b506103bf610edf565b3480156106a857600080fd5b506104357f000000000000000000000000000000000000000000000000000000000000000081565b3480156106dc57600080fd5b5061054461110e565b3480156106f157600080fd5b506104c7610700366004611b81565b60056020526000908152604090205460ff1681565b34801561072157600080fd5b5061051762278d0081565b34801561073857600080fd5b506013546104c790610100900460ff1681565b34801561075757600080fd5b506013546105859060ff1681565b34801561077157600080fd5b506104c7610780366004611b81565b60076020526000908152604090205460ff1681565b3480156107a157600080fd5b506104c76107b0366004611b81565b60046020526000908152604090205460ff1681565b3480156107d157600080fd5b506105177f000000000000000000000000000000000000000000000000000000000000000081565b34801561080557600080fd5b50610435600d5481565b34801561081b57600080fd5b5061082461116e565b604080519687526020870195909552938501929092526060840152608083015260a082015260c00161043f565b34801561085d57600080fd5b5061043560105481565b34801561087357600080fd5b506104c7610882366004611cf4565b600860209081526000928352604080842090915290825290205460ff1681565b3480156108ae57600080fd5b5061043560115481565b3480156108c457600080fd5b5061043560125481565b3480156108da57600080fd5b506104356108e9366004611b81565b60066020526000908152604090205481565b34801561090757600080fd5b50610435600f5481565b34801561091d57600080fd5b506103bf61120c565b34801561093257600080fd5b506104357f000000000000000000000000000000000000000000000000000000000000000081565b34801561096657600080fd5b506103bf611403565b34801561097b57600080fd5b5061046861098a366004611cdb565b611592565b34801561099b57600080fd5b506104356109aa366004611bdc565b6115a2565b3480156109bb57600080fd5b50600054610468906001600160a01b031681565b6001546001600160a01b031633146109fa5760405163058d9a1b60e01b815260040160405180910390fd5b60008054600180546001600160a01b038082166001600160a01b031980861682178755909216909255604051919092169283917ff8ccb027dfcd135e000e9d45e6cc2d662578a8825d4c45b5e32e0adf67e79ec69190a350565b6000546001600160a01b03163314610a7f57604051637bfa4b9f60e01b815260040160405180910390fd5b6001600160a01b038116610aa65760405163d92e233d60e01b815260040160405180910390fd5b600180546001600160a01b0319166001600160a01b0383811691821790925560008054604051929316917ffd22260ca7b3d2a5f6332770491ab546b6235bc73909c334f5e304d2fae455b19190a350565b6000546001600160a01b03163314610b2257604051637bfa4b9f60e01b815260040160405180910390fd5b60138054821515620100000262ff00001990911617905560405133907f553d0173aaf3da5fa192882a6593e57e95cbf10b294e2e1d5e60806cbeced46290610b6f90841515815260200190565b60405180910390a250565b6013546301000000900460ff1615610ba557604051630e62d69f60e01b815260040160405180910390fd5b6013805463ff00000019166301000000179081905562010000900460ff1615610be15760405163ab35696f60e01b815260040160405180910390fd5b3360009081526004602052604090205460ff16610c1157604051631bc2178f60e01b815260040160405180910390fd5b806001600160401b0316421115610c3b5760405163716dcc3960e01b815260040160405180910390fd5b610c46338383611626565b50506013805463ff00000019169055565b60606002805480602002602001604051908101604052809291908181526020018280548015610caf57602002820191906000526020600020905b81546001600160a01b03168152600190910190602001808311610c91575b5050505050905090565b6013546301000000900460ff1615610ce457604051630e62d69f60e01b815260040160405180910390fd5b6013805463ff00000019166301000000179081905562010000900460ff1615610d205760405163ab35696f60e01b815260040160405180910390fd5b826001600160401b0316421115610d4a5760405163716dcc3960e01b815260040160405180910390fd5b6000610d5685856115a2565b90506000610d6582858561180f565b6001600160a01b03811660009081526004602052604090205490915060ff16610da157604051631bc2178f60e01b815260040160405180910390fd5b6001600160a01b038116600090815260086020908152604080832085845290915290205460ff1615610de65760405163da360f7160e01b815260040160405180910390fd5b6001600160a01b03811660009081526008602090815260408083208584529091529020805460ff19166001179055610e1f818787611626565b50506013805463ff0000001916905550505050565b60028181548110610e4457600080fd5b6000918252602090912001546001600160a01b0316905081565b601354600090610100900460ff161580610e9157506001600160a01b03821660009081526005602052604090205460ff16155b80610eb457506001600160a01b0382166000908152600a602052604090205460ff165b80610eca5750600c546001600160401b03164210155b15610ed757506000919050565b5050600b5490565b6013546301000000900460ff1615610f0a57604051630e62d69f60e01b815260040160405180910390fd5b6013805463ff000000191663010000001790819055610100900460ff16610f44576040516332f2569b60e21b815260040160405180910390fd5b600c546001600160401b0316421015610f705760405163067e28df60e01b815260040160405180910390fd5b33600090815260096020526040902054801580610f8d5750600f54155b15610fab57604051631971fbf360e21b815260040160405180910390fd5b600e5460ff16610fc75747600d55600e805460ff191660011790555b600d54600003610fea576040516312d37ee560e31b815260040160405180910390fd5b6000600f5482600d54610ffd9190611d1e565b6110079190611d35565b9050478111156110145750475b80600003611035576040516312d37ee560e31b815260040160405180910390fd5b33600090815260096020526040812081905560128054839290611059908490611b52565b9091555050604051600090339083908381818185875af1925050503d80600081146110a0576040519150601f19603f3d011682016040523d82523d6000602084013e6110a5565b606091505b50509050806110c7576040516312171d8360e31b815260040160405180910390fd5b60405182815233907f5e31aea55cfddec0e476e8a63d863f49f2e9d8b5b4cb446bf0c4dfb663931b2c9060200160405180910390a250506013805463ff0000001916905550565b60606003805480602002602001604051908101604052809291908181526020018280548015610caf576020028201919060005260206000209081546001600160a01b03168152600190910190602001808311610c91575050505050905090565b60008060008060008060004790506000601360019054906101000a900460ff1680156111a45750600c546001600160401b031642105b80156111b35750601154601054115b6111be5760006111ce565b6011546010546111ce9190611d57565b905060008183116111e05760006111ea565b6111ea8284611d57565b600f54601054601154601254929d919c509a5090985093965094509192505050565b6013546301000000900460ff161561123757604051630e62d69f60e01b815260040160405180910390fd5b6013805463ff000000191663010000001790819055610100900460ff16611271576040516312d37ee560e31b815260040160405180910390fd5b600c546001600160401b0316421061129c5760405163f0f25a3360e01b815260040160405180910390fd5b3360009081526005602052604090205460ff166112cc5760405163644d871f60e01b815260040160405180910390fd5b336000908152600a602052604090205460ff16156112fd57604051630c8d9eab60e31b815260040160405180910390fd5b600b546000819003611322576040516312d37ee560e31b815260040160405180910390fd5b336000908152600a60205260408120805460ff191660011790556011805483929061134e908490611b52565b9091555050604051600090339083908381818185875af1925050503d8060008114611395576040519150601f19603f3d011682016040523d82523d6000602084013e61139a565b606091505b50509050806113bc576040516312171d8360e31b815260040160405180910390fd5b60405182815233907fec68461f5d4cc45c89e914cb8826a966c73dd35e5f97815ece0a01ffa4a025a6906020015b60405180910390a250506013805463ff00000019169055565b6013546301000000900460ff161561142e57604051630e62d69f60e01b815260040160405180910390fd5b6013805463ff000000191663010000001790556001600160401b037f00000000000000000000000000000000000000000000000000000000000000001642108061147f5750601354610100900460ff165b1561149d5760405163d0404f8560e01b815260040160405180910390fd5b33600090815260096020526040812054908190036114ce57604051631971fbf360e21b815260040160405180910390fd5b336000908152600960205260408120819055601280548392906114f2908490611b52565b9091555050604051600090339083908381818185875af1925050503d8060008114611539576040519150601f19603f3d011682016040523d82523d6000602084013e61153e565b606091505b5050905080611560576040516312171d8360e31b815260040160405180910390fd5b60405182815233907f33b805a5748a6a0b7957bc0cc438cf7f1aba7f7e70588e183b28e8fdf8c1dffe906020016113ea565b60038181548110610e4457600080fd5b60408051466020808301919091523060601b6bffffffffffffffffffffffff1916828401527f000000000000000000000000000000000000000000000000000000000000000060548301526074820185905260c084901b6001600160c01b03191660948301528251607c818403018152609c90920190925280519101205b92915050565b601354610100900460ff161561164f576040516346b8055b60e11b815260040160405180910390fd5b7f00000000000000000000000000000000000000000000000000000000000000006001600160401b031642106116985760405163716dcc3960e01b815260040160405180910390fd5b7f00000000000000000000000000000000000000000000000000000000000000008210156116d9576040516359fa4a9360e01b815260040160405180910390fd5b6001600160a01b03831660009081526007602052604090205460ff1615611713576040516335d9080560e01b815260040160405180910390fd5b6001600160a01b038316600090815260066020908152604080832085905560079091528120805460ff19166001908117909155601380549192909161175c90849060ff16611d6a565b82546101009290920a60ff818102199093169183160217909155601354604080518681526001600160401b038616602082015291909216918101919091526001600160a01b03851691507f2c76a65d82502668ea9d7fe51ac433317b77f527a47351230821c152ec926e0f9060600160405180910390a260135460ff7f0000000000000000000000000000000000000000000000000000000000000000811691161061180a5761180a6119b4565b505050565b60006041821461183257604051638baa579f60e01b815260040160405180910390fd5b6040517f19457468657265756d205369676e6564204d6573736167653a0a3332000000006020820152603c8101859052600090605c0160408051601f19818403018152918152815160209283012092508535918601359086013560001a7f7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a08211156118d057604051638baa579f60e01b815260040160405180910390fd5b601b8160ff1610156118ea576118e7601b82611d6a565b90505b8060ff16601b1415801561190257508060ff16601c14155b1561192057604051638baa579f60e01b815260040160405180910390fd5b6040805160008082526020820180845287905260ff841692820192909252606081018590526080810184905260019060a0016020604051602081039080840390855afa158015611974573d6000803e3d6000fd5b5050604051601f1901519150506001600160a01b0381166119a857604051638baa579f60e01b815260040160405180910390fd5b98975050505050505050565b4760008190036119d75760405163de30181f60e01b815260040160405180910390fd5b6003546000906119e79083611d35565b905060007f00000000000000000000000000000000000000000000000000000000000000008211611a185781611a3a565b7f00000000000000000000000000000000000000000000000000000000000000005b9050801580611a725750611a6f60047f0000000000000000000000000000000000000000000000000000000000000000611d35565b81105b15611a905760405163de30181f60e01b815260040160405180910390fd5b6013805461ff001916610100179055600b819055600354611ab19082611d1e565b601055611ac162278d0042611d83565b600c805467ffffffffffffffff19166001600160401b039290921691821790556013546010546040805142815260ff90931660208401528201849052606082015260808101919091527f413f72b79216d8739366506a2fb1de52866fa9251ee9d5b408ad03f8dd3569a29060a00160405180910390a1505050565b634e487b7160e01b600052601160045260246000fd5b8082018082111561162057611620611b3c565b80356001600160a01b0381168114611b7c57600080fd5b919050565b600060208284031215611b9357600080fd5b611b9c82611b65565b9392505050565b600060208284031215611bb557600080fd5b81358015158114611b9c57600080fd5b80356001600160401b0381168114611b7c57600080fd5b60008060408385031215611bef57600080fd5b82359150611bff60208401611bc5565b90509250929050565b6020808252825182820181905260009190848201906040850190845b81811015611c495783516001600160a01b031683529284019291840191600101611c24565b50909695505050505050565b60008060008060608587031215611c6b57600080fd5b84359350611c7b60208601611bc5565b925060408501356001600160401b0380821115611c9757600080fd5b818701915087601f830112611cab57600080fd5b813581811115611cba57600080fd5b886020828501011115611ccc57600080fd5b95989497505060200194505050565b600060208284031215611ced57600080fd5b5035919050565b60008060408385031215611d0757600080fd5b611d1083611b65565b946020939093013593505050565b808202811582820484141761162057611620611b3c565b600082611d5257634e487b7160e01b600052601260045260246000fd5b500490565b8181038181111561162057611620611b3c565b60ff818116838216019081111561162057611620611b3c565b6001600160401b03818116838216019080821115611da357611da3611b3c565b509291505056fea2646970667358221220a7a0861d05ed02e1ec226aa436262e89b660521c69b1063df6d8e1a5667fc9e064736f6c63430008180033',
};
