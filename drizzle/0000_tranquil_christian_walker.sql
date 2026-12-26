CREATE TABLE "guardian_attestations" (
	"id" serial PRIMARY KEY NOT NULL,
	"invite_token" text NOT NULL,
	"user_id" integer NOT NULL,
	"record_code" text NOT NULL,
	"commitment_hash" text NOT NULL,
	"guardian_label" text NOT NULL,
	"guardian_role" text NOT NULL,
	"guardian_contact_hint" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"source" text DEFAULT 'verified' NOT NULL,
	"note" text,
	"expires_at" timestamp,
	"acknowledged_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "guardian_attestations_invite_token_unique" UNIQUE("invite_token")
);
--> statement-breakpoint
CREATE TABLE "qr_proof_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_token" text NOT NULL,
	"user_id" integer NOT NULL,
	"record_code" text NOT NULL,
	"commitment_hash" text NOT NULL,
	"merkle_root" text NOT NULL,
	"merkle_steps_json" text NOT NULL,
	"merkle_version" integer DEFAULT 1 NOT NULL,
	"chain_tx_hash" text,
	"chain_network" text,
	"sealed_at_ms" text NOT NULL,
	"revoked" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "qr_proof_tokens_public_token_unique" UNIQUE("public_token")
);
--> statement-breakpoint
CREATE TABLE "timeline_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"record_code" text NOT NULL,
	"event_type" text NOT NULL,
	"status" text NOT NULL,
	"actor_role" text NOT NULL,
	"source" text DEFAULT 'verified' NOT NULL,
	"detail" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);
--> statement-breakpoint
CREATE TABLE "witness_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"record_code" text NOT NULL,
	"category" text NOT NULL,
	"encrypted_payload" text NOT NULL,
	"commitment_hash" text NOT NULL,
	"sealed_commitment_hash" text NOT NULL,
	"previous_block_hash" text NOT NULL,
	"block_hash" text NOT NULL,
	"sealed_block_hash" text NOT NULL,
	"guardian_threshold" integer DEFAULT 2 NOT NULL,
	"guardian_total" integer DEFAULT 3 NOT NULL,
	"chain_index" integer,
	"chain_integrity_status" text DEFAULT 'legacy_unverified' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"sealed_at_ms" text NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "guardian_attestations" ADD CONSTRAINT "guardian_attestations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_proof_tokens" ADD CONSTRAINT "qr_proof_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "witness_records" ADD CONSTRAINT "witness_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "guardian_attestations_unique_participant_uidx" ON "guardian_attestations" USING btree ("user_id","record_code","guardian_label","guardian_role");--> statement-breakpoint
CREATE INDEX "guardian_attestations_user_record_idx" ON "guardian_attestations" USING btree ("user_id","record_code");--> statement-breakpoint
CREATE INDEX "qr_proof_tokens_user_record_idx" ON "qr_proof_tokens" USING btree ("user_id","record_code");--> statement-breakpoint
CREATE INDEX "timeline_events_user_record_idx" ON "timeline_events" USING btree ("user_id","record_code");--> statement-breakpoint
CREATE UNIQUE INDEX "witness_records_user_code_uidx" ON "witness_records" USING btree ("user_id","record_code");--> statement-breakpoint
CREATE UNIQUE INDEX "witness_records_user_chain_index_uidx" ON "witness_records" USING btree ("user_id","chain_index");
