import { db } from "@/lib/db"
import { driveFolders, phoneNumberDriveFolders, phoneNumbers } from "@/lib/db/schema"
import { eq, inArray } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { audit } from "@/lib/audit"

/** Set exactly which folders a line's received faxes are saved to. Body: { folderIds: string[] } */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const body = await req.json().catch(() => ({}))
  if (!Array.isArray(body.folderIds) || body.folderIds.some((f: unknown) => typeof f !== "string"))
    return NextResponse.json({ error: "folderIds must be a list" }, { status: 400 })
  const wanted = [...new Set(body.folderIds as string[])]

  const line = await db.query.phoneNumbers.findFirst({ where: eq(phoneNumbers.id, id), columns: { id: true, number: true } })
  if (!line) return NextResponse.json({ error: "Line not found" }, { status: 404 })

  const known = wanted.length
    ? await db.select({ id: driveFolders.id, name: driveFolders.name }).from(driveFolders).where(inArray(driveFolders.id, wanted))
    : []
  if (known.length !== wanted.length) return NextResponse.json({ error: "Unknown folder" }, { status: 400 })

  const before = await db
    .select({ name: driveFolders.name })
    .from(phoneNumberDriveFolders)
    .innerJoin(driveFolders, eq(driveFolders.id, phoneNumberDriveFolders.driveFolderId))
    .where(eq(phoneNumberDriveFolders.phoneNumberId, id))

  await db.transaction(async (tx) => {
    await tx.delete(phoneNumberDriveFolders).where(eq(phoneNumberDriveFolders.phoneNumberId, id))
    if (wanted.length) await tx.insert(phoneNumberDriveFolders).values(wanted.map((f) => ({ phoneNumberId: id, driveFolderId: f })))
  })

  await audit({
    userId: (session?.user as { id?: string } | undefined)?.id,
    userEmail: session?.user?.email,
    action: "number.drive_folders",
    resourceType: "phone_number",
    resourceId: id,
    meta: { number: line.number, before: before.map((b) => b.name).sort(), after: known.map((k) => k.name).sort() },
  })
  return NextResponse.json({ folderIds: wanted })
}
