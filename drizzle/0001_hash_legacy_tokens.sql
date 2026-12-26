-- One-time idempotent data migration: hash any legacy 32-hex raw tokens in-place using SHA-256
-- so old public QR links and guardian invite links keep working after removing the raw-value lookup fallback.
UPDATE "qr_proof_tokens"
SET "public_token" = encode(sha256(convert_to(lower("public_token"), 'UTF8')), 'hex')
WHERE length("public_token") = 32 AND "public_token" ~ '^[0-9a-fA-F]{32}$';
--> statement-breakpoint
UPDATE "guardian_attestations"
SET "invite_token" = encode(sha256(convert_to(lower("invite_token"), 'UTF8')), 'hex')
WHERE length("invite_token") = 32 AND "invite_token" ~ '^[0-9a-fA-F]{32}$';

