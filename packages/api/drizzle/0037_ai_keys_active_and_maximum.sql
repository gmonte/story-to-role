ALTER TABLE "ai_keys" ADD COLUMN IF NOT EXISTS "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_keys" ADD COLUMN IF NOT EXISTS "maximumAvailable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ai_keys_user_id_active_unique" ON "ai_keys" USING btree ("userId") WHERE "ai_keys"."active";