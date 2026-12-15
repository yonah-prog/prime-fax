import { createHash, randomBytes } from "crypto"
import { and, eq, gt, isNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { passwordResetTokens, users } from "@/lib/db/schema"
import { sendPasswordResetEmail } from "@/lib/email"
import { audit } from "@/lib/audit"

const TTL_MS = 24 * 60 * 60 * 1000
const RESEND_GAP_MS = 60 * 1000

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

/**
 * What happened to a reset-link request.
 * - sent: a link was created and the email provider accepted it.
 * - send_failed: a link was created but the email did not go out.
 * - throttled: a link was already issued for this user in the last minute; nothing new was created.
 * - ineligible: no such user, or the account is locked; nothing was created.
 */
export type PasswordResetOutcome = "sent" | "send_failed" | "throttled" | "ineligible"

/**
 * Emails a one-time set-password link if the address belongs to an unlocked user.
 *
 * The outcome reveals whether an account exists, so it must only reach an authenticated admin.
 * The public "Forgot password" route must discard it and answer the same way every time.
 */
export async function requestPasswordReset(rawEmail: string, requestedBy?: { userId?: string | null; email?: string | null }): Promise<PasswordResetOutcome> {
  const email = rawEmail.trim().toLowerCase()
  if (!email) return "ineligible"
  const user = await db.query.users.findFirst({ where: eq(users.email, email) })
  if (!user || user.locked) return "ineligible"

  // One link a minute at most, so the form can't be used to flood an inbox.
  const recent = await db.query.passwordResetTokens.findFirst({
    where: and(eq(passwordResetTokens.userId, user.id), gt(passwordResetTokens.createdAt, new Date(Date.now() - RESEND_GAP_MS))),
  })
  if (recent) return "throttled"

  const token = randomBytes(32).toString("base64url")
  await db.insert(passwordResetTokens).values({
    userId: user.id,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + TTL_MS),
  })
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ""
  const sent = await sendPasswordResetEmail({ name: user.name, email: user.email, link: `${appUrl}/reset-password?token=${token}` })
  audit({
    userId: requestedBy?.userId ?? user.id,
    userEmail: requestedBy?.email ?? user.email,
    action: "password_reset_requested",
    resourceType: "user",
    resourceId: user.id,
    meta: { email: user.email, emailSent: sent },
  })
  return sent ? "sent" : "send_failed"
}

/** Sets a new password from a valid, unused, unexpired link. Returns an error message or null. */
export async function confirmPasswordReset(token: string, password: string, hashPassword: (p: string) => Promise<string>): Promise<string | null> {
  if (!token) return "This link is invalid."
  if (!password || password.length < 8) return "Password must be at least 8 characters."
  const row = await db.query.passwordResetTokens.findFirst({
    where: and(eq(passwordResetTokens.tokenHash, hashToken(token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())),
  })
  if (!row) return "This link has expired or was already used. Ask for a new one."
  const user = await db.query.users.findFirst({ where: eq(users.id, row.userId) })
  if (!user || user.locked) return "This account can't be reset. Contact your administrator."

  const passwordHash = await hashPassword(password)
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id))
    // Using one link retires every other open link for this user.
    await tx.update(passwordResetTokens).set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)))
  })
  audit({ userId: user.id, userEmail: user.email, action: "password_reset_completed", resourceType: "user", resourceId: user.id })
  return null
}
