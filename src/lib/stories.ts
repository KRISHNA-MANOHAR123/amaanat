import { RecordCategory } from './crypto';

export interface GenesisSeed {
  id: string;
  category: RecordCategory;
  title: string;
  district: string;
  custodianInitials: string;
  summary: string;
  salt: string;
  sealedAt: number;
  guardianThreshold: number;
  guardianTotal: number;
}

export const GENESIS_SEEDS: GenesisSeed[] = [
  {
    id: 'AMN-0001',
    category: 'Sample Household Record',
    title: 'Sample record 001',
    district: 'Demo District A',
    custodianInitials: 'SA',
    summary: 'Fictional placeholder entry for the hackathon demo. No real personal details, IDs, or property documents are stored here.',
    salt: '7c4e9f20a81b3d65e20941fc88b3aa12',
    sealedAt: 1765500000000,
    guardianThreshold: 2,
    guardianTotal: 3,
  },
  {
    id: 'AMN-0002',
    category: 'Sample Work Log',
    title: 'Sample record 002',
    district: 'Demo District B',
    custodianInitials: 'SB',
    summary: 'Fictional work-log entry representing 10 sample units completed during demo testing. Use only placeholder text when sealing.',
    salt: '1a9f0c44b72e8831d5509a2b4e7c6f08',
    sealedAt: 1765780000000,
    guardianThreshold: 2,
    guardianTotal: 3,
  },
  {
    id: 'AMN-0003',
    category: 'Sample Relief Record',
    title: 'Sample record 003',
    district: 'Demo District C',
    custodianInitials: 'SC',
    summary: 'Fictional relief batch entry demonstrating how a 2-of-3 oracle quorum threshold triggers testnet demo allocations above 140 mm.',
    salt: '5b88d120f3c94a77b61209ef3d841c55',
    sealedAt: 1766010000000,
    guardianThreshold: 2,
    guardianTotal: 3,
  },
];

export interface EscrowBeneficiary {
  id: string;
  name: string;
  village: string;
  walletPreview: string;
  amountInr: number;
  note: string;
}

export const ESCROW_BENEFICIARIES: EscrowBeneficiary[] = [
  {
    id: 'ben-1',
    name: 'Beneficiary 01 (sample)',
    village: 'Demo Zone A',
    walletPreview: '0x71C9…4aE2',
    amountInr: 4500,
    note: 'Simulated demo allocation (no real money)',
  },
  {
    id: 'ben-2',
    name: 'Beneficiary 02 (sample)',
    village: 'Demo Zone B',
    walletPreview: '0x38B4…91F0',
    amountInr: 4500,
    note: 'Simulated demo allocation (no real money)',
  },
  {
    id: 'ben-3',
    name: 'Beneficiary 03 (sample)',
    village: 'Demo Zone C',
    walletPreview: '0x9A12…7cD8',
    amountInr: 4500,
    note: 'Simulated demo allocation (no real money)',
  },
  {
    id: 'ben-4',
    name: 'Beneficiary 04 (sample)',
    village: 'Demo Zone D',
    walletPreview: '0x5E40…2bB6',
    amountInr: 4500,
    note: 'Simulated demo allocation (no real money)',
  },
];

