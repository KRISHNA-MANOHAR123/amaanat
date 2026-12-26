import type { WitnessRecord } from './crypto';
import type { GuardianRole, TimelineEventType, TimelineStatus } from './validation';

export type WorkspaceView =
  | 'dashboard'
  | 'records'
  | 'timeline'
  | 'verify'
  | 'attestations'
  | 'offline'
  | 'recovery'
  | 'relief'
  | 'settings';

export interface TimelineEventItem {
  id: string | number;
  recordCode: string;
  eventType: TimelineEventType;
  status: TimelineStatus;
  actorRole: string;
  source: 'verified' | 'simulated';
  detail: string;
  createdAt: string;
}

export interface GuardianAttestationItem {
  id: string | number;
  inviteToken: string;
  recordCode: string;
  commitmentHash: string;
  guardianLabel: string;
  guardianRole: GuardianRole | string;
  guardianContactHint: string | null;
  status: 'pending' | 'acknowledged' | 'revoked' | 'expired';
  source: 'verified' | 'simulated';
  note: string | null;
  expiresAt: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
}

export type PublicVerificationState = 'VERIFIED' | 'NOT VERIFIED' | 'PENDING';

export interface PublicVerifyResponse {
  verificationStatus: PublicVerificationState;
  referenceId?: string;
  commitmentHash?: string;
  merkleRoot?: string;
  sealedAt?: number;
  sealedAtSource?: 'client_reported';
  serverReceivedAt?: string | null;
  merkleInclusionValid?: boolean;
  commitmentMatchesSubmission?: boolean;
  blockchainStatus?: 'anchored' | 'self_reported_unverified' | 'pending_on_chain' | 'not_anchored' | 'unavailable';
  chainTxHash?: string | null;
  chainNetwork?: string | null;
  revoked?: boolean;
  expired?: boolean;
  reason: string;
  mode?: 'server' | 'guest-local';
}

export type OfflineSyncState = 'offline_only' | 'pending_sync' | 'synchronised' | 'conflict';

export interface OfflineVaultItem {
  clientId: string;
  /** Firebase UID that prepared the item; unset for guest items. */
  ownerUid?: string;
  record: WitnessRecord;
  syncStatus: OfflineSyncState;
  conflictReason?: string;
  preparedAt: number;
  lastSyncAttemptAt?: number;
  syncedAt?: number;
  onChainAnchored: false;
  protectedLocally?: boolean;
}

