import { db } from "@/lib/db"
import { phoneNumbers } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { resolvePortalFolder } from "@/lib/portal-drive"
import { audit as writeAudit } from "@/lib/audit"

/**
 * Set or clear the Drive folder a line's received faxes are saved to.
 * Body: { folder: string | null } — a folder name (reused or created), a Drive folder
 * link, or null/"" to stop saving this line's faxes to Drive.
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const input = typeof body.folder === "string" ? body.folder.trim() : ""

  const line = await db.query.phoneNumbers.findFirst({ where: eq(phoneNumbers.id, id), columns: { id: true, number: true } })
  if (!line) return NextResponse.json({ error: "Line not found" }, { status: 404 })

  if (!input) {
    await db.update(phoneNumbers).set({ portalDriveFolderId: null }).where(eq(phoneNumbers.id, id))
    await audit(session, line.id, line.number, null)
    return NextResponse.json({ folderId: null, folder: null })
  }

  let resolved
  try {
    resolved = await resolvePortalFolder(input)
  } catch (e) {
    console.error("Drive folder resolve failed:", e)
    return NextResponse.json({ error: "Google Drive didn't respond. Try again in a minute." }, { status: 502 })
  }
  if ("error" in resolved) return NextResponse.json({ error: resolved.error }, { status: 400 })

  await db.update(phoneNumbers).set({ portalDriveFolderId: resolved.folder.id }).where(eq(phoneNumbers.id, id))
  await audit(session, line.id, line.number, resolved.folder)
  return NextResponse.json({ folderId: resolved.folder.id, folder: resolved.folder })
}

async function audit(
  session: Awaited<ReturnType<typeof requireAdmin>>["session"],
  lineId: string,
  number: string,
  folder: { id: string; name: string } | null,
) {
  await writeAudit({
    userId: (session?.user as { id?: string } | undefined)?.id,
    userEmail: session?.user?.email,
    action: "number.drive_folder",
    resourceType: "phone_number",
    resourceId: lineId,
    meta: { number, folderId: folder?.id ?? null, folderName: folder?.name ?? null },
  })
}
