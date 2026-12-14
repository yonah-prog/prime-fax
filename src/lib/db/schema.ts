import { pgTable, uuid, text, timestamp, integer, pgEnum, boolean, unique } from "drizzle-orm/pg-core"

export const faxDirectionEnum = pgEnum("fax_direction", ["inbound", "outbound"])
export const faxStatusEnum = pgEnum("fax_status", ["queued", "sending", "delivered", "failed", "received", "scheduled"])
export const userRoleEnum = pgEnum("user_role", ["admin", "staff"])
export const pageSizeEnum = pgEnum("page_size", ["letter", "legal", "a4"])
export const resolutionEnum = pgEnum("fax_resolution", ["fine", "standard"])

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull().default("staff"),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  notifyInbound: boolean("notify_inbound").default(true).notNull(),
  notifyEmail: text("notify_email"),
  googleAccessToken: text("google_access_token"),
  googleRefreshToken: text("google_refresh_token"),
  googleTokenExpiry: timestamp("google_token_expiry"),
  googleDriveFolder: text("google_drive_folder"),
  assignedNumberId: uuid("assigned_number_id"),
  canViewInbound: boolean("can_view_inbound").default(true).notNull(),
  canViewAllSent: boolean("can_view_all_sent").default(true).notNull(),
  canDelete: boolean("can_delete").default(false).notNull(),
  secureMode: boolean("secure_mode").default(false).notNull(),
  require2FA: boolean("require_2fa").default(false).notNull(),
  locked: boolean("locked").default(false).notNull(),
  timezone: text("timezone").default("America/New_York").notNull(),
  defaultPage: text("default_page").default("/sent").notNull(),
  markAsRead: text("mark_as_read").default("any").notNull(),
  downloadFormat: text("download_format").default("pdf").notNull(),
  defaultPageSize: pageSizeEnum("default_page_size").default("letter").notNull(),
  defaultResolution: resolutionEnum("default_resolution").default("fine").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

export const coverSheetTemplates = pgTable("cover_sheet_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  fromName: text("from_name"),
  coverSheetMessage: text("cover_sheet_message"),
  contactInfo: text("contact_info"),
  isDefault: boolean("is_default").default(false).notNull(),
  fileUrl: text("file_url"),
  fileName: text("file_name"),
  logoUrl: text("logo_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

// A company (practice / brand) that owns one or more fax lines. Its logo and
// name head the standard cover sheet for every line linked to it; a company
// with no logo gets its name set as a text letterhead instead.
export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  // Fax-safe (1-bit, trimmed, 300 dpi) logo actually drawn on cover sheets.
  logoUrl: text("logo_url"),
  // The file as uploaded, kept so the fax-safe version can be regenerated.
  logoSourceUrl: text("logo_source_url"),
  // Optional letterhead lines under the logo (address, phone, website).
  contactInfo: text("contact_info"),
  // File-name template for the Drive copies of faxes received on this company's
  // lines, e.g. "{date}_{from10}_{id}". Null = built-in names. See lib/fax-file-name.ts.
  driveFileNameTemplate: text("drive_file_name_template"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

export const phoneNumbers = pgTable("phone_numbers", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull().unique(),
  label: text("label"),
  deptName: text("dept_name"),
  callerIdStatus: text("caller_id_status").default("pending").notNull(),
  telnyxNumberId: text("telnyx_number_id"),
  active: boolean("active").default(true).notNull(),
  isDefault: boolean("is_default").default(false).notNull(),
  coverSheetTemplateId: uuid("cover_sheet_template_id").references(() => coverSheetTemplates.id, { onDelete: "set null" }),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  googleDriveFolder: text("google_drive_folder"),
  inboundDriveFolder: text("inbound_drive_folder"),
  // Overrides the company's Drive file-name template for this line. Null = use the company's.
  driveFileNameTemplate: text("drive_file_name_template"),
  // Google Drive folder ID (not name) in the shared portal Drive account. When set,
  // every inbound fax on this line is also uploaded there — see lib/portal-drive.ts.
  // Deprecated: replaced by phone_number_drive_folders (0014). Kept, no longer read.
  portalDriveFolderId: text("portal_drive_folder_id"),
  forwardToNumber: text("forward_to_number"),
  notifyEmail: text("notify_email"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

export const faxes = pgTable("faxes", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id),
  direction: faxDirectionEnum("direction").notNull(),
  status: faxStatusEnum("status").notNull().default("queued"),
  fromNumber: text("from_number").notNull(),
  fromName: text("from_name"),
  toNumber: text("to_number").notNull(),
  recipientName: text("recipient_name"),
  subject: text("subject"),
  hasCoverSheet: boolean("has_cover_sheet").default(false).notNull(),
  coverSheetMessage: text("cover_sheet_message"),
  contactInfo: text("contact_info"),
  pageSize: pageSizeEnum("page_size").default("letter").notNull(),
  resolution: resolutionEnum("resolution").default("fine").notNull(),
  telnyxFaxId: text("telnyx_fax_id").unique(),
  humblefaxId: text("humblefax_id").unique(),
  fileUrl: text("file_url"),
  fileName: text("file_name"),
  pages: integer("pages"),
  notes: text("notes"),
  errorMessage: text("error_message"),
  scheduledAt: timestamp("scheduled_at"),
  readAt: timestamp("read_at"),
  trashedAt: timestamp("trashed_at"),
  broadcastId: uuid("broadcast_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

export const contacts = pgTable("contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  faxNumber: text("fax_number").notNull(),
  company: text("company"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

export const blockedNumbers = pgTable("blocked_numbers", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull().unique(),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id),
  userEmail: text("user_email"),
  action: text("action").notNull(),
  resourceType: text("resource_type"),
  resourceId: text("resource_id"),
  meta: text("meta"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

export const userPhoneNumbers = pgTable("user_phone_numbers", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  phoneNumberId: uuid("phone_number_id").notNull().references(() => phoneNumbers.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [unique("upn_user_number").on(t.userId, t.phoneNumberId)])

export const groups = pgTable("groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

export const userGroups = pgTable("user_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [unique("ug_user_group").on(t.userId, t.groupId)])

// Google Drive folders received faxes can be saved to (in the portal Drive account),
// and which lines save to each. A line can save to several folders.
export const driveFolders = pgTable("drive_folders", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  folderId: text("folder_id").notNull().unique(),
  // What the folder is for, e.g. "Picked up into the CareTend NY fax queue".
  purpose: text("purpose"),
  // The Google account this app shared the folder with when it created it.
  sharedWith: text("shared_with"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

export const phoneNumberDriveFolders = pgTable("phone_number_drive_folders", {
  id: uuid("id").primaryKey().defaultRandom(),
  phoneNumberId: uuid("phone_number_id").notNull().references(() => phoneNumbers.id, { onDelete: "cascade" }),
  driveFolderId: uuid("drive_folder_id").notNull().references(() => driveFolders.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [unique("pndf_number_folder").on(t.phoneNumberId, t.driveFolderId)])

export type User = typeof users.$inferSelect
export type Fax = typeof faxes.$inferSelect
export type PhoneNumber = typeof phoneNumbers.$inferSelect
export type CoverSheetTemplate = typeof coverSheetTemplates.$inferSelect
export type Company = typeof companies.$inferSelect
export type Contact = typeof contacts.$inferSelect
export type BlockedNumber = typeof blockedNumbers.$inferSelect
export type AuditLog = typeof auditLogs.$inferSelect
export type UserPhoneNumber = typeof userPhoneNumbers.$inferSelect
export type Group = typeof groups.$inferSelect
export type UserGroup = typeof userGroups.$inferSelect

// One-time links for "Forgot password". Only a SHA-256 of the token is stored.
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})
