-- The companies table and phone_numbers.company_id are created by 0012.
-- This migration only links users to a company. Idempotent so it is a safe
-- no-op on databases where the column already exists.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "company_id" uuid;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "users" ADD CONSTRAINT "users_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
