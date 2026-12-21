import { auth } from "@/auth"
import { db } from "@/lib/db"
import { users, phoneNumbers, userPhoneNumbers } from "@/lib/db/schema"
import { audit } from "@/lib/audit"
import { and, eq } from "drizzle-orm"
import { NextResponse } from "next/server"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const user = await db.query.users.findFirst({ where: eq(users.id, session.user.id) })
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json({
    name: user.name,
    email: user.email,
    timezone: user.timezone,
    defaultPage: user.defaultPage,
    markAsRead: user.markAsRead,
    downloadFormat: user.downloadFormat,
    defaultPageSize: user.defaultPageSize,
    defaultResolution: user.defaultResolution,
    secureMode: user.secureMode,
    require2FA: user.require2FA,
    assignedNumberId: user.assignedNumberId,
  })
}

export async function PATCH(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return NextResponse.json({ error: "Name must be a non-empty string" }, { status: 400 })
    }
  }

  // assignedNumberId feeds fax-access (it is added to the user's visible inbound
  // numbers), so a user must not be able to point it at a line they were never
  // given. Non-admins may clear it, keep it as is, or pick a number an admin has
  // already granted them through user_phone_numbers.
  let assignedNumberChanged = false
  if (body.assignedNumberId !== undefined && body.assignedNumberId !== null) {
    const numberId = body.assignedNumberId
    if (typeof numberId !== "string" || !UUID_RE.test(numberId)) {
      return NextResponse.json({ error: "Invalid number" }, { status: 400 })
    }
    const isAdmin = (session.user as { role?: string }).role === "admin"
    if (isAdmin) {
      const exists = await db.query.phoneNumbers.findFirst({
        where: eq(phoneNumbers.id, numberId),
        columns: { id: true },
      })
      if (!exists) return NextResponse.json({ error: "Invalid number" }, { status: 400 })
      assignedNumberChanged = true
    } else {
      const current = await db.query.users.findFirst({
        where: eq(users.id, session.user.id),
        columns: { assignedNumberId: true },
      })
      if (current?.assignedNumberId !== numberId) {
        // The join also proves the number exists. An unknown id and an ungranted
        // one get the same answer, so number ids can't be probed.
        const [grant] = await db
          .select({ id: phoneNumbers.id })
          .from(userPhoneNumbers)
          .innerJoin(phoneNumbers, eq(userPhoneNumbers.phoneNumberId, phoneNumbers.id))
          .where(and(eq(userPhoneNumbers.userId, session.user.id), eq(userPhoneNumbers.phoneNumberId, numberId)))
          .limit(1)
        if (!grant) {
          audit({ userId: session.user.id, userEmail: session.user.email, action: "assigned_number_denied", resourceType: "user", resourceId: session.user.id, meta: { assignedNumberId: numberId } })
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        assignedNumberChanged = true
      }
    }
  } else if (body.assignedNumberId === null) {
    assignedNumberChanged = true
  }

  const set: Record<string, unknown> = {}
  if (body.name !== undefined) set.name = body.name.trim()
  if (body.timezone !== undefined) set.timezone = body.timezone
  if (body.defaultPage !== undefined) set.defaultPage = body.defaultPage
  if (body.markAsRead !== undefined) set.markAsRead = body.markAsRead
  if (body.downloadFormat !== undefined) set.downloadFormat = body.downloadFormat
  if (body.defaultPageSize !== undefined) set.defaultPageSize = body.defaultPageSize
  if (body.defaultResolution !== undefined) set.defaultResolution = body.defaultResolution
  if (body.secureMode !== undefined) set.secureMode = !!body.secureMode
  if (body.require2FA !== undefined) set.require2FA = !!body.require2FA
  if (body.assignedNumberId !== undefined) set.assignedNumberId = body.assignedNumberId

  if (Object.keys(set).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 })
  }

  await db.update(users).set(set).where(eq(users.id, session.user.id))
  if (assignedNumberChanged) {
    audit({ userId: session.user.id, userEmail: session.user.email, action: "assigned_number_changed", resourceType: "user", resourceId: session.user.id, meta: { assignedNumberId: body.assignedNumberId } })
  }
  return NextResponse.json({ ok: true })
}
