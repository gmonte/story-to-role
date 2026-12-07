ALTER TABLE "openings" ADD COLUMN IF NOT EXISTS "encryptedRecruiterName" text;--> statement-breakpoint
ALTER TABLE "openings" ADD COLUMN IF NOT EXISTS "encryptedRecruiterUrl" text;