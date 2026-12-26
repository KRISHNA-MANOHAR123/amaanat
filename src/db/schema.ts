import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  nextRecordSeq: integer('next_record_seq').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow(),
});

/**
 * Every sensitive human-readable field (title, district, summary, salt) is stored
 * strictly as AES-256-GCM ciphertext (`v2:kid:iv:authTag:ciphertext`). Even with full
 * database read access, plaintext records cannot be read without the key.
 */
export const witnessRecords = pgTable(
  'witness_records',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    recordCode: text('record_code').notNull(),
    category: text('category').notNull(),
    encryptedPayload: text('encrypted_payload').notNull(),
    commitmentHash: text('commitment_hash').notNull(),
    sealedCommitmentHash: text('sealed_commitment_hash').notNull(),
    previousBlockHash: text('previous_block_hash').notNull(),
    blockHash: text('block_hash').notNull(),
    sealedBlockHash: text('sealed_block_hash').notNull(),
    guardianThreshold: integer('guardian_threshold').notNull().default(2),
    guardianTotal: integer('guardian_total').notNull().default(3),
    chainIndex: integer('chain_index'),
    chainIntegrityStatus: text('chain_integrity_status').notNull().default('legacy_unverified'),
    version: integer('version').notNull().default(1),
    sealedAtMs: text('sealed_at_ms').notNull(),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('witness_records_user_code_uidx').on(table.userId, table.recordCode),
    uniqueIndex('witness_records_user_chain_index_uidx').on(table.userId, table.chainIndex),
  ]
);

/**
 * Append-only Trust Timeline audit trail.
 * Ordinary users cannot edit or delete individual timeline events.
 */
export const timelineEvents = pgTable(
  'timeline_events',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    recordCode: text('record_code').notNull(),
    eventType: text('event_type').notNull(),
    status: text('status').notNull(), // 'verified' | 'failed' | 'pending' | 'recorded'
    actorRole: text('actor_role').notNull(),
    source: text('source').notNull().default('verified'), // 'verified' | 'simulated'
    detail: text('detail').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('timeline_events_user_record_idx').on(table.userId, table.recordCode),
  ]
);

/**
 * Public One-Scan QR Verification Tokens.
 * Contains ONLY unpredictable public verification IDs and cryptographic metadata.
 * NEVER stores raw record contents, titles, filenames, salts, or personal info.
 */
export const qrProofTokens = pgTable(
  'qr_proof_tokens',
  {
    id: serial('id').primaryKey(),
    publicToken: text('public_token').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    recordCode: text('record_code').notNull(),
    commitmentHash: text('commitment_hash').notNull(),
    merkleRoot: text('merkle_root').notNull(),
    merkleStepsJson: text('merkle_steps_json').notNull(),
    merkleVersion: integer('merkle_version').notNull().default(1),
    chainTxHash: text('chain_tx_hash'),
    chainNetwork: text('chain_network'),
    sealedAtMs: text('sealed_at_ms').notNull(),
    revoked: boolean('revoked').notNull().default(false),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('qr_proof_tokens_user_record_idx').on(table.userId, table.recordCode),
  ]
);

/**
 * Multi-Guardian Attestation records (distinct from 2-of-3 cryptographic key recovery).
 * Tracks controlled participant acknowledgements (e.g., Teacher, Lab Assistant, Administrator).
 */
export const guardianAttestations = pgTable(
  'guardian_attestations',
  {
    id: serial('id').primaryKey(),
    inviteToken: text('invite_token').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    recordCode: text('record_code').notNull(),
    commitmentHash: text('commitment_hash').notNull(),
    guardianLabel: text('guardian_label').notNull(),
    guardianRole: text('guardian_role').notNull(),
    guardianContactHint: text('guardian_contact_hint'),
    status: text('status').notNull().default('pending'), // 'pending' | 'acknowledged' | 'revoked' | 'expired'
    source: text('source').notNull().default('verified'), // 'verified' | 'simulated'
    note: text('note'),
    expiresAt: timestamp('expires_at'),
    acknowledgedAt: timestamp('acknowledged_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('guardian_attestations_unique_participant_uidx').on(
      table.userId,
      table.recordCode,
      table.guardianLabel,
      table.guardianRole
    ),
    index('guardian_attestations_user_record_idx').on(table.userId, table.recordCode),
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  records: many(witnessRecords),
  timeline: many(timelineEvents),
  qrTokens: many(qrProofTokens),
  attestations: many(guardianAttestations),
}));

export const witnessRecordsRelations = relations(witnessRecords, ({ one }) => ({
  owner: one(users, {
    fields: [witnessRecords.userId],
    references: [users.id],
  }),
}));

export const timelineEventsRelations = relations(timelineEvents, ({ one }) => ({
  owner: one(users, {
    fields: [timelineEvents.userId],
    references: [users.id],
  }),
}));

export const qrProofTokensRelations = relations(qrProofTokens, ({ one }) => ({
  owner: one(users, {
    fields: [qrProofTokens.userId],
    references: [users.id],
  }),
}));

export const guardianAttestationsRelations = relations(guardianAttestations, ({ one }) => ({
  owner: one(users, {
    fields: [guardianAttestations.userId],
    references: [users.id],
  }),
}));

