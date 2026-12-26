/**
 * Amaanat ethers v6 Web3 Integration
 * - Drives wallet connection, network switching, on-chain sealing,
 *   Merkle root checkpointing, read-only public verification, and
 *   parametric relief escrow oracle attestation.
 * - Strictly driven by VITE_* environment variables matching deployments/<network>.json.
 * - Uses full compiled ABIs from contract-artifacts.ts (including custom errors and 5-arg ReliefTriggered).
 * - Never invents deployed addresses or transaction hashes.
 */

import {
  BrowserProvider,
  Contract,
  ContractFactory,
  Interface,
  JsonRpcProvider,
  formatEther,
  id as keccakId,
  isAddress,
  parseEther,
  type Eip1193Provider,
  type EventLog,
} from 'ethers';
import { ESCROW_ARTIFACT, REGISTRY_ARTIFACT } from './contract-artifacts';

const RUNTIME_DEPLOYMENT_KEY = 'amaanat_sepolia_deployment_v1';
const SEPOLIA_CHAIN_ID = 11155111;
const SEPOLIA_RPC_URL = 'https://ethereum-sepolia-rpc.publicnode.com';
const SEPOLIA_EXPLORER_URL = 'https://sepolia.etherscan.io';
const DEFAULT_ESCROW_EXPIRY_SECONDS = 30 * 86400; // 30 days
const MAX_ESCROW_BENEFICIARIES = 500;
const MAX_REGISTRY_GUARDIANS = 5;

const COMBINED_ERROR_INTERFACE = new Interface(
  Array.from(
    new Map(
      [...REGISTRY_ARTIFACT.abi, ...ESCROW_ARTIFACT.abi]
        .filter((entry) => entry.type === 'error')
        .map((entry) => [entry.name, entry] as const)
    ).values()
  )
);

export interface DeploymentConfig {
  networkName: string;
  chainId: number | null;
  rpcUrl: string;
  explorerUrl: string;
  registryAddress: string;
  escrowAddress: string;
  registryConfigured: boolean;
  escrowConfigured: boolean;
}

export interface WalletState {
  connected: boolean;
  address: string | null;
  chainId: number | null;
  networkName: string | null;
  wrongNetwork: boolean;
}

export interface TxOutcome {
  hash: string;
  explorerUrl: string | null;
}

export interface SealRecordTxOutcome extends TxOutcome {
  guardianMode: 'multi-guardian' | 'single-guardian-demo';
  guardianCount: number;
  guardianThreshold: number;
}

export interface OnChainRecordLookup {
  found: boolean;
  commitment: string;
  categoryTag: string;
  owner: string;
  sealedAt: number;
  guardianThreshold: number;
  revoked: boolean;
  explorerUrl: string | null;
}

export interface OnChainOracleDetail {
  address: string;
  attested: boolean;
  latestReadingMm: number;
}

export interface OnChainEscrowSnapshot {
  attestationCount: number;
  requiredOracles: number;
  disasterTriggered: boolean;
  thresholdMm: number;
  totalDonationsEth: string;
  totalReservedWei: string;
  totalClaimedWei: string;
  totalReservedEth: string;
  totalClaimedEth: string;
  totalRefundedEth: string;
  unreservedBalanceEth: string;
  paused: boolean;
  balanceEth: string;
  expiryTimestamp: number;
  claimDeadline: number;
  beneficiaryCount: number;
  oracles: OnChainOracleDetail[];
}

type WalletEthereumProvider = Eip1193Provider & {
  isMetaMask?: boolean;
  providers?: WalletEthereumProvider[];
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
};

interface Eip6963ProviderDetail {
  info?: { rdns?: string; name?: string };
  provider?: WalletEthereumProvider;
}

declare global {
  interface Window {
    ethereum?: WalletEthereumProvider;
  }
}

const discoveredEip6963Providers: Eip6963ProviderDetail[] = [];
let eip6963Initialized = false;

export function isInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function initEip6963Discovery(): void {
  if (eip6963Initialized || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }
  eip6963Initialized = true;
  window.addEventListener('eip6963:announceProvider', (event: Event) => {
    const detail = (event as CustomEvent<Eip6963ProviderDetail>).detail;
    if (!detail?.provider) return;
    const exists = discoveredEip6963Providers.some((item) => item.provider === detail.provider);
    if (!exists) {
      discoveredEip6963Providers.push(detail);
    }
  });
  try {
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  } catch {
    // Ignore restricted environments
  }
}

export function getInjectedProvider(): WalletEthereumProvider | null {
  if (typeof window === 'undefined') return null;
  initEip6963Discovery();
  if (discoveredEip6963Providers.length > 0) {
    const metaMask = discoveredEip6963Providers.find(
      (item) =>
        item.info?.rdns === 'io.metamask' ||
        item.info?.name?.toLowerCase().includes('metamask') ||
        item.provider?.isMetaMask
    );
    return metaMask?.provider ?? discoveredEip6963Providers[0].provider ?? null;
  }
  const eth = window.ethereum;
  if (!eth) return null;
  if (Array.isArray(eth.providers) && eth.providers.length > 0) {
    return eth.providers.find((p) => p.isMetaMask) ?? eth.providers[0];
  }
  return eth;
}

function requireInjectedProvider(): WalletEthereumProvider {
  const injected = getInjectedProvider();
  if (!injected) {
    if (isInsideIframe()) {
      throw new Error(
        'No wallet detected inside this preview frame. Browser wallet extensions like MetaMask do not inject into iframes — open the app in a new tab to connect.'
      );
    }
    throw new Error('No browser wallet extension detected.');
  }
  return injected;
}

export const REGISTRY_ABI = REGISTRY_ARTIFACT.abi;
export const ESCROW_ABI = ESCROW_ARTIFACT.abi;

function cleanEnv(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function sanitizeExplorerUrl(raw: unknown): string {
  const cleaned = cleanEnv(raw).replace(/\/+$/, '');
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:') return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

interface RuntimeDeploymentRecord {
  networkName?: string;
  chainId?: number;
  rpcUrl?: string;
  explorerUrl?: string;
  registryAddress?: string;
  escrowAddress?: string;
}

function readRuntimeDeployment(): RuntimeDeploymentRecord {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(RUNTIME_DEPLOYMENT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as RuntimeDeploymentRecord;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveRuntimeDeployment(record: RuntimeDeploymentRecord): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized: RuntimeDeploymentRecord = {
      ...record,
      explorerUrl: sanitizeExplorerUrl(record.explorerUrl),
    };
    window.localStorage.setItem(RUNTIME_DEPLOYMENT_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage errors
  }
}

export function clearRuntimeDeployment(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(RUNTIME_DEPLOYMENT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getDeploymentConfig(): DeploymentConfig {
  const env = ((import.meta as unknown as { env?: Record<string, unknown> }).env ?? {}) as Record<
    string,
    unknown
  >;
  const saved = readRuntimeDeployment();
  const envRegistry = cleanEnv(env.VITE_REGISTRY_ADDRESS);
  const envEscrow = cleanEnv(env.VITE_ESCROW_ADDRESS);

  const networkName =
    cleanEnv(env.VITE_NETWORK_NAME) || cleanEnv(saved.networkName) || 'Not yet deployed';
  const rawChainId = cleanEnv(env.VITE_CHAIN_ID);
  const parsedEnvChainId = rawChainId ? Number.parseInt(rawChainId, 10) : Number.NaN;
  const chainId =
    Number.isInteger(parsedEnvChainId) && parsedEnvChainId > 0
      ? parsedEnvChainId
      : typeof saved.chainId === 'number' && saved.chainId > 0
        ? saved.chainId
        : null;
  const rpcUrl = cleanEnv(env.VITE_RPC_URL) || cleanEnv(saved.rpcUrl);
  const explorerUrl =
    sanitizeExplorerUrl(env.VITE_EXPLORER_URL) || sanitizeExplorerUrl(saved.explorerUrl);
  const registryAddress = envRegistry || cleanEnv(saved.registryAddress);
  const escrowAddress = envEscrow || cleanEnv(saved.escrowAddress);

  const registryConfigured = Boolean(isAddress(registryAddress) && chainId);
  const escrowConfigured = Boolean(isAddress(escrowAddress) && chainId);

  return {
    networkName,
    chainId,
    rpcUrl,
    explorerUrl,
    registryAddress: registryConfigured ? registryAddress : '',
    escrowAddress: escrowConfigured ? escrowAddress : '',
    registryConfigured,
    escrowConfigured,
  };
}

export function isAnyContractConfigured(): boolean {
  const cfg = getDeploymentConfig();
  return cfg.registryConfigured || cfg.escrowConfigured;
}

export function toBytes32Hex(hex64: string): string {
  const clean = hex64.trim().replace(/^0x/i, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(clean)) {
    throw new Error('Commitment must be a 64-character SHA-256 hex digest.');
  }
  return `0x${clean}`;
}

export function buildExplorerTxUrl(hash: string): string | null {
  const { explorerUrl } = getDeploymentConfig();
  return explorerUrl ? `${explorerUrl}/tx/${hash}` : null;
}

export function buildExplorerAddressUrl(address: string): string | null {
  const { explorerUrl } = getDeploymentConfig();
  return explorerUrl && isAddress(address) ? `${explorerUrl}/address/${address}` : null;
}

export function shortAddress(address: string | null | undefined): string {
  if (!address) return '';
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function tryDecodeCustomErrorName(raw: {
  data?: unknown;
  info?: { error?: { data?: unknown } };
}): string {
  const candidates = [raw?.data, raw?.info?.error?.data];
  for (const cand of candidates) {
    if (typeof cand === 'string' && /^0x[a-f0-9]{8,}$/i.test(cand)) {
      try {
        const parsed = COMBINED_ERROR_INTERFACE.parseError(cand);
        if (parsed?.name) return parsed.name;
      } catch {
        // Not a known custom error selector
      }
    }
  }
  return '';
}

export function formatWeb3Error(err: unknown): string {
  const raw = err as {
    code?: string | number;
    reason?: string;
    shortMessage?: string;
    message?: string;
    data?: unknown;
    info?: { error?: { code?: number; message?: string; data?: unknown } };
  };
  const code = raw?.code ?? raw?.info?.error?.code;
  const decodedErrorName = tryDecodeCustomErrorName(raw);
  const rawDetail = String(
    decodedErrorName ||
      raw?.reason ||
      raw?.info?.error?.message ||
      raw?.shortMessage ||
      raw?.message ||
      ''
  );
  const msg = rawDetail.toLowerCase();

  if (
    code === 'ACTION_REJECTED' ||
    code === 4001 ||
    msg.includes('user rejected') ||
    msg.includes('user denied') ||
    msg.includes('request rejected') ||
    msg.includes('rejected the request')
  ) {
    return 'Transaction was cancelled in your wallet. Nothing was sent on-chain.';
  }
  if (code === 'INSUFFICIENT_FUNDS' || msg.includes('insufficient funds')) {
    return 'Your wallet does not have enough Sepolia ETH to cover gas for this transaction.';
  }
  if (
    code === 'NETWORK_ERROR' ||
    msg.includes('network changed') ||
    msg.includes('wrong network') ||
    msg.includes('chain mismatch') ||
    msg.includes('switch your wallet to') ||
    msg.includes('switch wallet to') ||
    msg.includes('unsupported chain')
  ) {
    return 'Switch your wallet to the Sepolia testnet (Chain ID 11155111) and retry.';
  }
  if (
    msg.includes('nonce too low') ||
    msg.includes('replacement fee too low') ||
    msg.includes('already known')
  ) {
    return 'A previous transaction from this wallet is still pending. Wait a few seconds and try again.';
  }
  if (msg.includes('notrootpublisher')) {
    return 'Only an authorized root publisher wallet can anchor Merkle roots in AmaanatRegistry.';
  }
  if (msg.includes('notoracle')) {
    return 'This wallet is not registered as an authorized oracle on AmaanatReliefEscrow.';
  }
  if (msg.includes('alreadysealed')) {
    return 'This commitment hash is already recorded on-chain.';
  }
  if (msg.includes('duplicatemerkleroot')) {
    return 'This Merkle root has already been anchored in an earlier checkpoint.';
  }
  if (msg.includes('alreadyattested')) {
    return 'This oracle wallet has already attested to the rainfall threshold for this round.';
  }
  if (msg.includes('alreadytriggered')) {
    return 'Relief escrow has already reached quorum and triggered allocations.';
  }
  if (msg.includes('insufficientescrowfunds')) {
    return 'Escrow balance is below the minimum viable payout floor (25% of target per family). Fund the escrow on testnet before triggering.';
  }
  if (msg.includes('attestationexpired')) {
    return 'The attestation deadline or escrow round has expired.';
  }
  if (msg.includes('contractpaused')) {
    return 'The contract is temporarily paused by its administrator.';
  }
  if (msg.includes('preview frame') || msg.includes('iframes')) {
    return 'Browser wallet extensions (like MetaMask) usually do not run inside embedded preview frames. Open the app in a new browser tab to connect your wallet.';
  }
  if (msg.includes('no ethereum provider') || msg.includes('wallet extension')) {
    return 'No browser wallet detected. Install MetaMask or another EIP-1193 wallet to sign testnet transactions.';
  }
  if (msg.includes('not yet deployed') || msg.includes('not configured')) {
    return 'Smart contract addresses are not configured yet. Deploy to a testnet and set VITE_REGISTRY_ADDRESS / VITE_ESCROW_ADDRESS.';
  }
  const safeReason = rawDetail
    .replace(/\s+/g, ' ')
    .replace(/0x[a-f0-9]{64,}/gi, '0x…')
    .slice(0, 140);
  if (safeReason && !safeReason.includes('undefined')) {
    return `Wallet/network rejected the transaction: ${safeReason}`;
  }
  return 'The wallet or network could not complete this request. Check your selected network and try again.';
}

export async function connectWallet(): Promise<WalletState> {
  const injected = requireInjectedProvider();
  const provider = new BrowserProvider(injected);
  await provider.send('eth_requestAccounts', []);
  const signer = await provider.getSigner();
  const address = await signer.getAddress();
  const network = await provider.getNetwork();
  const chainId = Number(network.chainId);
  const cfg = getDeploymentConfig();
  return {
    connected: true,
    address,
    chainId,
    networkName: network.name === 'unknown' ? `Chain ${chainId}` : network.name,
    wrongNetwork: cfg.chainId !== null && chainId !== cfg.chainId,
  };
}

export async function getConnectedWalletSnapshot(): Promise<WalletState> {
  const injected = getInjectedProvider();
  if (!injected) {
    return { connected: false, address: null, chainId: null, networkName: null, wrongNetwork: false };
  }
  const provider = new BrowserProvider(injected);
  const accounts = (await provider.send('eth_accounts', [])) as string[];
  if (!accounts || accounts.length === 0) {
    return { connected: false, address: null, chainId: null, networkName: null, wrongNetwork: false };
  }
  const network = await provider.getNetwork();
  const chainId = Number(network.chainId);
  const cfg = getDeploymentConfig();
  return {
    connected: true,
    address: accounts[0],
    chainId,
    networkName: network.name === 'unknown' ? `Chain ${chainId}` : network.name,
    wrongNetwork: cfg.chainId !== null && chainId !== cfg.chainId,
  };
}

export async function switchToConfiguredNetwork(): Promise<void> {
  const injected = requireInjectedProvider();
  const cfg = getDeploymentConfig();
  if (!cfg.chainId) {
    throw new Error('Target testnet chain ID is not configured yet.');
  }
  const hexChainId = `0x${cfg.chainId.toString(16)}`;
  try {
    await injected.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: hexChainId }],
    });
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 4902 && cfg.rpcUrl) {
      await injected.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: hexChainId,
            chainName: cfg.networkName,
            rpcUrls: [cfg.rpcUrl],
            blockExplorerUrls: cfg.explorerUrl ? [cfg.explorerUrl] : undefined,
          },
        ],
      });
      return;
    }
    throw err;
  }
}

function getReadOnlyProvider(): JsonRpcProvider | BrowserProvider | null {
  const cfg = getDeploymentConfig();
  if (cfg.rpcUrl) {
    return new JsonRpcProvider(cfg.rpcUrl, cfg.chainId ?? undefined);
  }
  const injected = getInjectedProvider();
  if (injected) {
    return new BrowserProvider(injected);
  }
  return null;
}

export function prepareSealRecordArgs(params: {
  ownerAddress: string;
  commitmentHash: string;
  category: string;
  guardianThreshold: number;
  guardians?: string[];
}): {
  commitment: string;
  categoryTag: string;
  guardians: string[];
  threshold: number;
  guardianMode: 'multi-guardian' | 'single-guardian-demo';
} {
  if (!isAddress(params.ownerAddress)) {
    throw new Error('Signer wallet address is invalid.');
  }
  const commitment = toBytes32Hex(params.commitmentHash);
  const categoryTag = keccakId(params.category);

  const supplied = (params.guardians ?? []).map((g) => g.trim()).filter(Boolean);
  if (supplied.length > 0) {
    if (supplied.length > MAX_REGISTRY_GUARDIANS) {
      throw new Error(`At most ${MAX_REGISTRY_GUARDIANS} guardian addresses are allowed on-chain.`);
    }
    if (supplied.some((g) => !isAddress(g))) {
      throw new Error('All guardian addresses must be valid 0x Ethereum addresses.');
    }
    if (new Set(supplied.map((g) => g.toLowerCase())).size !== supplied.length) {
      throw new Error('Guardian addresses must be unique.');
    }
    if (
      !Number.isInteger(params.guardianThreshold) ||
      params.guardianThreshold < 1 ||
      params.guardianThreshold > supplied.length
    ) {
      throw new Error(
        `Guardian threshold must be between 1 and ${supplied.length} (got ${params.guardianThreshold}).`
      );
    }
    return {
      commitment,
      categoryTag,
      guardians: supplied,
      threshold: params.guardianThreshold,
      guardianMode: 'multi-guardian',
    };
  }

  // Explicit single-guardian demo fallback when no guardian wallet addresses were supplied.
  return {
    commitment,
    categoryTag,
    guardians: [params.ownerAddress],
    threshold: 1,
    guardianMode: 'single-guardian-demo',
  };
}

/**
 * Anchors only the salted SHA-256 commitment hash and category tag.
 * Raw record text, file names, and salts are NEVER passed to the contract.
 * Accepts real guardian wallet addresses when provided; otherwise uses an explicitly
 * labelled 1-of-1 single-guardian demo fallback with the caller wallet.
 */
export async function sealRecordOnChain(params: {
  commitmentHash: string;
  category: string;
  guardianThreshold: number;
  guardians?: string[];
}): Promise<SealRecordTxOutcome> {
  const cfg = getDeploymentConfig();
  if (!cfg.registryConfigured) {
    throw new Error('AmaanatRegistry contract is not configured yet.');
  }
  const injected = requireInjectedProvider();
  const provider = new BrowserProvider(injected);
  const net = await provider.getNetwork();
  if (cfg.chainId && Number(net.chainId) !== cfg.chainId) {
    throw new Error(`Wrong network: switch wallet to ${cfg.networkName} before sealing on-chain.`);
  }
  const signer = await provider.getSigner();
  const ownerAddr = await signer.getAddress();
  const prepared = prepareSealRecordArgs({
    ownerAddress: ownerAddr,
    commitmentHash: params.commitmentHash,
    category: params.category,
    guardianThreshold: params.guardianThreshold,
    guardians: params.guardians,
  });

  const contract = new Contract(cfg.registryAddress, REGISTRY_ABI, signer);
  const tx = await contract.sealRecord(
    prepared.commitment,
    prepared.categoryTag,
    prepared.guardians,
    prepared.threshold
  );
  await tx.wait();
  return {
    hash: tx.hash as string,
    explorerUrl: buildExplorerTxUrl(tx.hash as string),
    guardianMode: prepared.guardianMode,
    guardianCount: prepared.guardians.length,
    guardianThreshold: prepared.threshold,
  };
}

export async function anchorMerkleRootOnChain(rootHex: string, leafCount: number): Promise<TxOutcome> {
  const cfg = getDeploymentConfig();
  if (!cfg.registryConfigured) {
    throw new Error('AmaanatRegistry contract is not configured yet.');
  }
  const injected = requireInjectedProvider();
  const provider = new BrowserProvider(injected);
  const net = await provider.getNetwork();
  if (cfg.chainId && Number(net.chainId) !== cfg.chainId) {
    throw new Error(`Wrong network: switch wallet to ${cfg.networkName} before anchoring.`);
  }
  const signer = await provider.getSigner();
  const contract = new Contract(cfg.registryAddress, REGISTRY_ABI, signer);
  const rootBytes32 = toBytes32Hex(rootHex);
  const tx =
    leafCount > 0
      ? await contract.anchorCheckpoint(rootBytes32, leafCount)
      : await contract.anchorMerkleRoot(rootBytes32);
  await tx.wait();
  return {
    hash: tx.hash as string,
    explorerUrl: buildExplorerTxUrl(tx.hash as string),
  };
}

type RecordTuple = [string, string, string, bigint, number, boolean];

export interface RegistryReaderLike {
  computeRecordId?: (owner: string, commitment: string) => Promise<string>;
  records: (recordKey: string) => Promise<RecordTuple>;
  filters?: {
    RecordSealed?: (recordId: null, commitment: string) => unknown;
  };
  queryFilter?: (filter: unknown, fromBlock?: number | string, toBlock?: number | string) => Promise<Array<EventLog | { args?: { recordId?: string } }>>;
}

export async function lookupCommitmentWithRegistryContract(
  contract: RegistryReaderLike,
  commitmentHex: string,
  ownerAddress?: string,
  explorerUrl: string | null = null
): Promise<OnChainRecordLookup> {
  const commitment = toBytes32Hex(commitmentHex);

  // 1. When ownerAddress is provided, compute deterministic v2 recordId = keccak256(owner, commitment)
  if (ownerAddress && isAddress(ownerAddress)) {
    let recordId = commitment;
    if (typeof contract.computeRecordId === 'function') {
      try {
        recordId = await contract.computeRecordId(ownerAddress, commitment);
      } catch {
        recordId = commitment;
      }
    }
    const result = await contract.records(recordId);
    if (Number(result[3]) > 0) {
      return {
        found: true,
        commitment: result[0],
        categoryTag: result[1],
        owner: result[2],
        sealedAt: Number(result[3]),
        guardianThreshold: Number(result[4]),
        revoked: Boolean(result[5]),
        explorerUrl,
      };
    }
  } else if (contract.filters?.RecordSealed && typeof contract.queryFilter === 'function') {
    // 2. Without ownerAddress, query indexed RecordSealed(recordId, commitment, ...) events
    //    because v2 records are keyed by keccak256(owner, commitment), not raw commitment.
    try {
      const filter = contract.filters.RecordSealed(null, commitment);
      const logs = await contract.queryFilter(filter, 0, 'latest');
      for (let i = logs.length - 1; i >= 0; i--) {
        const log = logs[i];
        const recId =
          (log as EventLog).args?.recordId ??
          ((log as EventLog).args ? String((log as EventLog).args[0]) : '');
        if (recId && /^0x[a-f0-9]{64}$/i.test(recId)) {
          const result = await contract.records(recId);
          if (Number(result[3]) > 0) {
            return {
              found: true,
              commitment: result[0],
              categoryTag: result[1],
              owner: result[2],
              sealedAt: Number(result[3]),
              guardianThreshold: Number(result[4]),
              revoked: Boolean(result[5]),
              explorerUrl,
            };
          }
        }
      }
    } catch {
      // Fall through to legacy v1 commitment lookup below
    }
  }

  // 3. Fallback for legacy v1 registries keyed directly by commitment
  const legacyResult = await contract.records(commitment);
  const sealedAt = Number(legacyResult[3]);
  return {
    found: sealedAt > 0,
    commitment: legacyResult[0],
    categoryTag: legacyResult[1],
    owner: legacyResult[2],
    sealedAt,
    guardianThreshold: Number(legacyResult[4]),
    revoked: Boolean(legacyResult[5]),
    explorerUrl,
  };
}

/**
 * Public read-only verification — does NOT require a connected wallet when VITE_RPC_URL is set.
 */
export async function verifyCommitmentOnChain(
  commitmentHex: string,
  ownerAddress?: string
): Promise<OnChainRecordLookup> {
  const cfg = getDeploymentConfig();
  if (!cfg.registryConfigured) {
    throw new Error('AmaanatRegistry contract is not yet deployed or configured.');
  }
  const provider = getReadOnlyProvider();
  if (!provider) {
    throw new Error('No public RPC URL configured for read-only verification.');
  }
  const contract = new Contract(cfg.registryAddress, REGISTRY_ABI, provider);
  return lookupCommitmentWithRegistryContract(
    contract as unknown as RegistryReaderLike,
    commitmentHex,
    ownerAddress,
    buildExplorerAddressUrl(cfg.registryAddress)
  );
}

export interface EscrowReaderLike {
  attestationCount: () => Promise<number | bigint>;
  requiredOracles: () => Promise<number | bigint>;
  disasterTriggered: () => Promise<boolean>;
  thresholdMm: () => Promise<bigint>;
  totalDonations: () => Promise<bigint>;
  totalReserved: () => Promise<bigint>;
  totalClaimed: () => Promise<bigint>;
  totalRefunded: () => Promise<bigint>;
  expiryTimestamp: () => Promise<bigint>;
  claimDeadline?: () => Promise<bigint>;
  beneficiaryCount: () => Promise<bigint>;
  oracleCount: () => Promise<bigint>;
  getOracles?: () => Promise<string[]>;
  oracles: (index: number) => Promise<string>;
  hasAttestedThreshold: (oracle: string) => Promise<boolean>;
  latestReadingMm: (oracle: string) => Promise<bigint>;
  paused: () => Promise<boolean>;
}

export async function readEscrowSnapshotWithContract(
  contract: EscrowReaderLike,
  balance: bigint,
  nowUnix: number = Math.floor(Date.now() / 1000)
): Promise<OnChainEscrowSnapshot> {
  const [
    attestationCount,
    requiredOracles,
    disasterTriggered,
    thresholdMm,
    totalDonations,
    totalReserved,
    totalClaimed,
    totalRefunded,
    expiryTimestamp,
    beneficiaryCount,
    oracleCount,
    paused,
  ] = await Promise.all([
    contract.attestationCount(),
    contract.requiredOracles(),
    contract.disasterTriggered(),
    contract.thresholdMm(),
    contract.totalDonations(),
    contract.totalReserved(),
    contract.totalClaimed(),
    contract.totalRefunded(),
    contract.expiryTimestamp(),
    contract.beneficiaryCount(),
    contract.oracleCount(),
    contract.paused(),
  ]);

  let claimDeadlineSec = 0;
  if (typeof contract.claimDeadline === 'function') {
    try {
      claimDeadlineSec = Number(await contract.claimDeadline());
    } catch {
      claimDeadlineSec = 0;
    }
  }

  let oracleAddresses: string[] = [];
  if (typeof contract.getOracles === 'function') {
    try {
      oracleAddresses = await contract.getOracles();
    } catch {
      oracleAddresses = [];
    }
  }
  if (oracleAddresses.length === 0 && Number(oracleCount) > 0) {
    const count = Number(oracleCount);
    oracleAddresses = await Promise.all(
      Array.from({ length: count }, (_, i) => contract.oracles(i))
    );
  }

  const oracleDetails: OnChainOracleDetail[] = await Promise.all(
    oracleAddresses.map(async (addr) => {
      const [attested, reading] = await Promise.all([
        contract.hasAttestedThreshold(addr),
        contract.latestReadingMm(addr),
      ]);
      return {
        address: addr,
        attested: Boolean(attested),
        latestReadingMm: Number(reading),
      };
    })
  );

  const claimWindowOpen =
    Boolean(disasterTriggered) && (claimDeadlineSec === 0 || nowUnix < claimDeadlineSec);
  const outstandingReserved =
    claimWindowOpen && totalReserved > totalClaimed ? totalReserved - totalClaimed : 0n;
  const unreserved = balance > outstandingReserved ? balance - outstandingReserved : 0n;

  return {
    attestationCount: Number(attestationCount),
    requiredOracles: Number(requiredOracles),
    disasterTriggered: Boolean(disasterTriggered),
    thresholdMm: Number(thresholdMm),
    totalDonationsEth: formatEther(totalDonations),
    totalReservedWei: totalReserved.toString(),
    totalClaimedWei: totalClaimed.toString(),
    totalReservedEth: formatEther(totalReserved),
    totalClaimedEth: formatEther(totalClaimed),
    totalRefundedEth: formatEther(totalRefunded),
    unreservedBalanceEth: formatEther(unreserved),
    paused: Boolean(paused),
    balanceEth: formatEther(balance),
    expiryTimestamp: Number(expiryTimestamp),
    claimDeadline: claimDeadlineSec,
    beneficiaryCount: Number(beneficiaryCount),
    oracles: oracleDetails,
  };
}

export async function readEscrowStatusOnChain(): Promise<OnChainEscrowSnapshot> {
  const cfg = getDeploymentConfig();
  if (!cfg.escrowConfigured) {
    throw new Error('AmaanatReliefEscrow contract is not yet deployed or configured.');
  }
  const provider = getReadOnlyProvider();
  if (!provider) {
    throw new Error('No public RPC URL configured for read-only escrow status.');
  }
  const contract = new Contract(cfg.escrowAddress, ESCROW_ABI, provider);
  const balance = await provider.getBalance(cfg.escrowAddress);
  return readEscrowSnapshotWithContract(contract as unknown as EscrowReaderLike, balance);
}

export async function submitRainfallReadingOnChain(
  rainfallMm: number,
  deadlineUnixSeconds?: number
): Promise<TxOutcome> {
  const cfg = getDeploymentConfig();
  if (!cfg.escrowConfigured) {
    throw new Error('AmaanatReliefEscrow contract is not configured yet.');
  }
  const injected = requireInjectedProvider();
  const provider = new BrowserProvider(injected);
  const net = await provider.getNetwork();
  if (cfg.chainId && Number(net.chainId) !== cfg.chainId) {
    throw new Error(
      `Wrong network: switch wallet to ${cfg.networkName} before submitting an oracle reading.`
    );
  }
  const signer = await provider.getSigner();
  const contract = new Contract(cfg.escrowAddress, ESCROW_ABI, signer);
  const deadline = deadlineUnixSeconds ?? Math.floor(Date.now() / 1000) + 3600;
  const tx = await contract.submitRainfallReading(BigInt(Math.round(rainfallMm)), BigInt(deadline));
  await tx.wait();
  return {
    hash: tx.hash as string,
    explorerUrl: buildExplorerTxUrl(tx.hash as string),
  };
}

export async function switchToSepolia(): Promise<void> {
  const injected = requireInjectedProvider();
  const hexChainId = `0x${SEPOLIA_CHAIN_ID.toString(16)}`;
  try {
    await injected.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: hexChainId }],
    });
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await injected.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: hexChainId,
            chainName: 'Sepolia',
            nativeCurrency: { name: 'SepoliaETH', symbol: 'ETH', decimals: 18 },
            rpcUrls: [SEPOLIA_RPC_URL],
            blockExplorerUrls: [SEPOLIA_EXPLORER_URL],
          },
        ],
      });
      return;
    }
    throw err;
  }
}

export interface DeployedContractOutcome {
  address: string;
  txHash: string;
  explorerUrl: string;
}

async function ensureSepoliaSigner() {
  const injected = requireInjectedProvider();
  let provider = new BrowserProvider(injected);
  let net = await provider.getNetwork();
  if (Number(net.chainId) !== SEPOLIA_CHAIN_ID) {
    await switchToSepolia();
    provider = new BrowserProvider(injected);
    net = await provider.getNetwork();
    if (Number(net.chainId) !== SEPOLIA_CHAIN_ID) {
      throw new Error('Wrong network: switch your wallet to Sepolia (Chain ID 11155111) before deploying.');
    }
  }
  const signer = await provider.getSigner();
  const address = await signer.getAddress();
  const balance = await provider.getBalance(address);
  if (balance === 0n) {
    throw new Error('INSUFFICIENT_FUNDS: Sepolia wallet has 0 ETH.');
  }
  return { provider, signer, address };
}

export async function deployRegistryOnSepolia(): Promise<DeployedContractOutcome> {
  const { provider, signer, address: adminAddr } = await ensureSepoliaSigner();
  const factory = new ContractFactory(REGISTRY_ARTIFACT.abi, REGISTRY_ARTIFACT.bytecode, signer);
  const deployTxReq = await factory.getDeployTransaction(adminAddr, BigInt(0));
  const est = await provider.estimateGas({ ...deployTxReq, from: adminAddr });
  const gasLimit = (est * 125n) / 100n;

  const contract = await factory.deploy(adminAddr, BigInt(0), { gasLimit });
  const deployTx = contract.deploymentTransaction();
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  const txHash = deployTx?.hash ?? '';
  return {
    address,
    txHash,
    explorerUrl: txHash
      ? `${SEPOLIA_EXPLORER_URL}/tx/${txHash}`
      : `${SEPOLIA_EXPLORER_URL}/address/${address}`,
  };
}

export interface DeployEscrowParams {
  oracles: string[];
  beneficiaries: string[];
  thresholdMm: number;
  requiredOracles: number;
  expiryTimestamp?: number;
  expirySeconds?: number;
  roundId?: number;
  payoutPerFamilyEth?: string;
}

export function validateAndBuildEscrowDeployParams(
  params: DeployEscrowParams & { nowUnix?: number }
): {
  oracles: string[];
  beneficiaries: string[];
  thresholdMm: bigint;
  requiredOracles: number;
  payoutPerFamilyWei: bigint;
  expiryTimestamp: bigint;
  roundId: bigint;
} {
  const validOracles = params.oracles.map((a) => a.trim()).filter(Boolean);
  const validBeneficiaries = params.beneficiaries.map((a) => a.trim()).filter(Boolean);

  if (validOracles.length === 0) {
    throw new Error('At least one oracle address is required.');
  }
  if (validOracles.some((a) => !isAddress(a))) {
    throw new Error('All oracle addresses must be valid 0x Ethereum addresses.');
  }
  if (new Set(validOracles.map((a) => a.toLowerCase())).size !== validOracles.length) {
    throw new Error('Each oracle address must be different.');
  }
  if (
    !Number.isInteger(params.requiredOracles) ||
    params.requiredOracles < 1 ||
    params.requiredOracles > validOracles.length
  ) {
    throw new Error(
      `Required oracle quorum must be an integer between 1 and ${validOracles.length}.`
    );
  }
  if (validBeneficiaries.length < 1 || validBeneficiaries.length > MAX_ESCROW_BENEFICIARIES) {
    throw new Error(
      `Beneficiary list must contain between 1 and ${MAX_ESCROW_BENEFICIARIES} addresses.`
    );
  }
  if (validBeneficiaries.some((a) => !isAddress(a))) {
    throw new Error('All beneficiary addresses must be valid 0x Ethereum addresses.');
  }
  if (new Set(validBeneficiaries.map((a) => a.toLowerCase())).size !== validBeneficiaries.length) {
    throw new Error('Each beneficiary address must be different.');
  }
  if (!Number.isFinite(params.thresholdMm) || Math.round(params.thresholdMm) <= 0) {
    throw new Error('Rainfall trigger threshold must be a positive number.');
  }

  const nowSec = params.nowUnix ?? Math.floor(Date.now() / 1000);
  const resolvedExpiry =
    params.expiryTimestamp !== undefined
      ? Math.floor(params.expiryTimestamp)
      : nowSec + Math.floor(params.expirySeconds ?? DEFAULT_ESCROW_EXPIRY_SECONDS);
  if (!Number.isFinite(resolvedExpiry) || resolvedExpiry <= nowSec) {
    throw new Error('Escrow expiry timestamp must be in the future.');
  }

  const resolvedRoundId = params.roundId ?? 1;
  if (!Number.isInteger(resolvedRoundId) || resolvedRoundId < 0) {
    throw new Error('Escrow roundId must be a non-negative integer.');
  }

  const payoutEthStr = (params.payoutPerFamilyEth ?? '0.001').trim();
  const payoutPerFamilyWei = parseEther(payoutEthStr);
  if (payoutPerFamilyWei <= 0n) {
    throw new Error('Payout per family must be greater than 0 ETH.');
  }

  return {
    oracles: validOracles,
    beneficiaries: validBeneficiaries,
    thresholdMm: BigInt(Math.round(params.thresholdMm)),
    requiredOracles: params.requiredOracles,
    payoutPerFamilyWei,
    expiryTimestamp: BigInt(resolvedExpiry),
    roundId: BigInt(resolvedRoundId),
  };
}

export async function deployEscrowOnSepolia(
  params: DeployEscrowParams
): Promise<DeployedContractOutcome> {
  const validated = validateAndBuildEscrowDeployParams(params);
  const { provider, signer, address: adminAddr } = await ensureSepoliaSigner();
  const factory = new ContractFactory(ESCROW_ARTIFACT.abi, ESCROW_ARTIFACT.bytecode, signer);
  const args = [
    adminAddr,
    validated.thresholdMm,
    validated.requiredOracles,
    validated.payoutPerFamilyWei,
    validated.expiryTimestamp,
    validated.roundId,
    validated.oracles,
    validated.beneficiaries,
  ] as const;

  const deployTxReq = await factory.getDeployTransaction(...args);
  const est = await provider.estimateGas({ ...deployTxReq, from: adminAddr });
  const gasLimit = (est * 125n) / 100n;

  const contract = await factory.deploy(...args, { gasLimit });
  const deployTx = contract.deploymentTransaction();
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  const txHash = deployTx?.hash ?? '';
  return {
    address,
    txHash,
    explorerUrl: txHash
      ? `${SEPOLIA_EXPLORER_URL}/tx/${txHash}`
      : `${SEPOLIA_EXPLORER_URL}/address/${address}`,
  };
}

export async function fundEscrowOnSepolia(escrowAddress: string, ethAmount = '0.01'): Promise<TxOutcome> {
  if (!isAddress(escrowAddress)) {
    throw new Error('Escrow address is invalid.');
  }
  const { signer } = await ensureSepoliaSigner();
  const tx = await signer.sendTransaction({
    to: escrowAddress,
    value: parseEther(ethAmount),
  });
  await tx.wait();
  return {
    hash: tx.hash,
    explorerUrl: `${SEPOLIA_EXPLORER_URL}/tx/${tx.hash}`,
  };
}

