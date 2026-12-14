import { db } from "@/lib/db"
import { companies } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { audit } from "@/lib/audit"
import { validateFaxFileNameTemplate } from "@/lib/fax-file-name"

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const { name, contactInfo, driveFileNameTemplate } = await req.json()
  const set: Record<string, unknown> = { updatedAt: new Date() }
  if (name !== undefined) {
    if (!name?.trim()) return NextResponse.json({ error: "Name is required" }, { status: 400 })
    set.name = name.trim()
  }
  if (contactInfo !== undefined) set.contactInfo = contactInfo?.trim() || null

  // Drive file-name template: "" or null clears it (back to the built-in names).
  let templateBefore: string | null | undefined
  if (driveFileNameTemplate !== undefined) {
    if (driveFileNameTemplate !== null && typeof driveFileNameTemplate !== "string") {
      return NextResponse.json({ error: "The file name template must be text" }, { status: 400 })
    }
    const template = driveFileNameTemplate?.trim() || null
    const invalid = validateFaxFileNameTemplate(template)
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
    set.driveFileNameTemplate = template
    const before = await db.query.companies.findFirst({ where: eq(companies.id, id), columns: { driveFileNameTemplate: true } })
    if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 })
    templateBefore = before.driveFileNameTemplate
  }

  try {
    const [row] = await db.update(companies).set(set).where(eq(companies.id, id)).returning()
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })
    if (templateBefore !== undefined && templateBefore !== row.driveFileNameTemplate) {
      await audit({
        userId: (session?.user as { id?: string } | undefined)?.id,
        userEmail: session?.user?.email,
        action: "company.drive_file_name_template_changed",
        resourceType: "company",
        resourceId: id,
        meta: { company: row.name, from: templateBefore, to: row.driveFileNameTemplate },
      })
    }
    return NextResponse.json(row)
  } catch {
    return NextResponse.json({ error: "A company with that name already exists" }, { status: 409 })
  }
}

// Lines linked to the company are unlinked (ON DELETE SET NULL) and fall back
// to the text letterhead.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  await db.delete(companies).where(eq(companies.id, id))
  return NextResponse.json({ ok: true })
}
