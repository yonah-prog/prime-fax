import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { audit } from "@/lib/audit"
import { requireAdmin } from "@/lib/require-admin"
import { requestPasswordReset, type PasswordResetOutcome } from "@/lib/password-reset"
import { eq } from "drizzle-orm"
import bcrypt from "bcryptjs"
import { NextResponse } from "next/server"

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error, session } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const body = await req.json()

  // Email the user a one-time set-password link. The admin never sees the link or a password.
  if (body.sendResetLink === true) {
    const target = await db.query.users.findFirst({ where: eq(users.id, id) })
    if (!target) return NextResponse.json({ error: "User not found.", reason: "not_found" }, { status: 404 })
    if (target.locked) {
      return NextResponse.json({ error: "This account is locked. Unlock it before sending a reset link.", reason: "locked" }, { status: 409 })
    }
    let outcome: PasswordResetOutcome
    try {
      outcome = await requestPasswordReset(target.email, { userId: session!.user?.id, email: session!.user?.email })
    } catch (e) {
      console.error("[admin-users] reset link failed:", e instanceof Error ? e.message : e)
      return NextResponse.json({ error: "Could not create a reset link. Try again.", reason: "error" }, { status: 500 })
    }
    if (outcome === "sent") return NextResponse.json({ ok: true, emailSent: true })
    if (outcome === "throttled") {
      return NextResponse.json({ error: "A reset link was already sent to this user in the last minute. Wait a minute and try again.", reason: "throttled" }, { status: 429 })
    }
    if (outcome === "send_failed") {
      return NextResponse.json({ error: "The email could not be sent (email provider error). No link reached the user. Wait a minute and try again.", reason: "send_failed", emailSent: false }, { status: 502 })
    }
    // "ineligible": the account was locked or removed between the lookup above and the request.
    return NextResponse.json({ error: "This account can't be sent a reset link (locked or removed).", reason: "ineligible" }, { status: 409 })
  }

  if (body.password !== undefined) {
    if (!body.password || body.password.length < 8) {
      return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 })
    }
    const passwordHash = await bcrypt.hash(body.password, 12)
    await db.update(users).set({ passwordHash }).where(eq(users.id, id))
    audit({ userId: session!.user?.id, userEmail: session!.user?.email, action: "password_reset", resourceType: "user", resourceId: id })
    return NextResponse.json({ ok: true })
  }

  if (body.role !== undefined) {
    const role = body.role === "admin" ? "admin" : "staff"
    await db.update(users).set({ role }).where(eq(users.id, id))
    audit({ userId: session!.user?.id, userEmail: session!.user?.email, action: "role_changed", resourceType: "user", resourceId: id, meta: { role } })
    return NextResponse.json({ ok: true })
  }

  const updates: Record<string, unknown> = {}
  if (body.assignedNumberId !== undefined) updates.assignedNumberId = body.assignedNumberId
  if (body.companyId !== undefined) updates.companyId = body.companyId || null
  if (body.canViewInbound !== undefined) updates.canViewInbound = !!body.canViewInbound
  if (body.canViewAllSent !== undefined) updates.canViewAllSent = !!body.canViewAllSent
  if (body.canDelete !== undefined) updates.canDelete = !!body.canDelete
  if (body.secureMode !== undefined) updates.secureMode = !!body.secureMode
  if (body.require2FA !== undefined) updates.require2FA = !!body.require2FA
  if (body.locked !== undefined) updates.locked = !!body.locked

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 })
  }

  await db.update(users).set(updates).where(eq(users.id, id))
  audit({ userId: session!.user?.id, userEmail: session!.user?.email, action: "permissions_updated", resourceType: "user", resourceId: id, meta: updates })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error, session } = await requireAdmin()
  if (error) return error

  const { id } = await params
  if (id === session!.user?.id) {
    return NextResponse.json({ error: "Cannot delete your own account" }, { status: 400 })
  }

  await db.delete(users).where(eq(users.id, id))
  audit({ userId: session!.user?.id, userEmail: session!.user?.email, action: "user_deleted", resourceType: "user", resourceId: id })
  return NextResponse.json({ ok: true })
}
