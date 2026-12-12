-- New users see only their own sent faxes until an admin ticks "All Sent".
-- Changes the column default only; existing users keep their current setting.
ALTER TABLE "users" ALTER COLUMN "can_view_all_sent" SET DEFAULT false;
