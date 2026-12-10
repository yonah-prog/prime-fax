-- Known Google Drive destinations for received faxes, and which lines save to each.
-- Replaces the single phone_numbers.portal_drive_folder_id (kept, no longer read).
CREATE TABLE IF NOT EXISTS "drive_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"folder_id" text NOT NULL,
	"purpose" text,
	"shared_with" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "drive_folders_name_unique" UNIQUE("name"),
	CONSTRAINT "drive_folders_folder_id_unique" UNIQUE("folder_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "phone_number_drive_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"phone_number_id" uuid NOT NULL,
	"drive_folder_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "pndf_number_folder" UNIQUE("phone_number_id","drive_folder_id")
);--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "phone_number_drive_folders" ADD CONSTRAINT "pndf_phone_number_id_fk" FOREIGN KEY ("phone_number_id") REFERENCES "public"."phone_numbers"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "phone_number_drive_folders" ADD CONSTRAINT "pndf_drive_folder_id_fk" FOREIGN KEY ("drive_folder_id") REFERENCES "public"."drive_folders"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
-- Carry over every folder already in use, so routing is unchanged by this migration.
-- Admins rename these on the Google Drive Folders page.
INSERT INTO "drive_folders" ("name", "folder_id")
SELECT DISTINCT 'Drive folder ' || left(trim("portal_drive_folder_id"), 8), trim("portal_drive_folder_id")
FROM "phone_numbers"
WHERE nullif(trim("portal_drive_folder_id"), '') IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "phone_number_drive_folders" ("phone_number_id", "drive_folder_id")
SELECT p."id", f."id"
FROM "phone_numbers" p
JOIN "drive_folders" f ON f."folder_id" = trim(p."portal_drive_folder_id")
ON CONFLICT DO NOTHING;
