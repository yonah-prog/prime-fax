import { db } from "@/lib/db"
import { driveFolders } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { audit } from "@/lib/audit"

/** Rename a folder or change its purpose note. Doesn't touch the folder in Drive. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const set: Partial<typeof driveFolders.$inferInsert> = {}
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : ""
    if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 })
    set.name = name
  }
  if (body.purpose !== undefined) set.purpose = typeof body.purpose === "string" ? body.purpose.trim() || null : null

  try {
    const [row] = await db.update(driveFolders).set(set).where(eq(driveFolders.id, id)).returning()
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })
    await audit({
      userId: (session?.user as { id?: string } | undefined)?.id,
      userEmail: session?.user?.email,
      action: "drive_folder.updated",
      resourceType: "drive_folder",
      resourceId: id,
      meta: set,
    })
    return NextResponse.json(row)
  } catch {
    return NextResponse.json({ error: "There's already a folder with that name." }, { status: 409 })
  }
}

/**
 * Remove a folder from the list. Lines stop saving to it; the folder and its files
 * stay in Google Drive.
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const [row] = await db.delete(driveFolders).where(eq(driveFolders.id, id)).returning()
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })
  await audit({
    userId: (session?.user as { id?: string } | undefined)?.id,
    userEmail: session?.user?.email,
    action: "drive_folder.removed",
    resourceType: "drive_folder",
    resourceId: id,
    meta: { name: row.name, folderId: row.folderId },
  })
  return NextResponse.json({ ok: true })
}
