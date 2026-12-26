-- Item 5: Monotonic per-user record sequence to prevent record code reuse after deletion.
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "next_record_seq" integer NOT NULL DEFAULT 1;
--> statement-breakpoint
UPDATE "users" u
SET "next_record_seq" = GREATEST(
  u."next_record_seq",
  COALESCE(
    (
      SELECT MAX((regexp_match(code, '^AMN-([0-9]+)$'))[1]::integer) + 1
      FROM (
        SELECT record_code AS code FROM witness_records WHERE user_id = u.id
        UNION ALL
        SELECT record_code AS code FROM timeline_events WHERE user_id = u.id
        UNION ALL
        SELECT record_code AS code FROM guardian_attestations WHERE user_id = u.id
        UNION ALL
        SELECT record_code AS code FROM qr_proof_tokens WHERE user_id = u.id
      ) all_codes
      WHERE code ~ '^AMN-[0-9]+$'
    ),
    1
  )
);

