-- Per-company file-name template for the Google Drive copies of received faxes
-- (see src/lib/fax-file-name.ts). NULL = keep the built-in names.
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "drive_file_name_template" text;
