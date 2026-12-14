import { db } from "@/lib/db"
import { phoneNumbers } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { releaseNumber } from "@/lib/telnyx"
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { audit } from "@/lib/audit"
import { validateFaxFileNameTemplate } from "@/lib/fax-file-name"

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const body = await req.json()
  const { label, isDefault, deptName, coverSheetTemplateId, companyId, inboundDriveFolder, forwardToNumber, notifyEmail, driveFileNameTemplate } = body

  // Drive file-name override for this line: "" or null clears it (use the company's).
  // Checked before anything is written.
  let template: string | null = null
  let templateBefore: string | null | undefined
  if (driveFileNameTemplate !== undefined) {
    if (driveFileNameTemplate !== null && typeof driveFileNameTemplate !== "string") {
      return NextResponse.json({ error: "The file name template must be text" }, { status: 400 })
    }
    template = driveFileNameTemplate?.trim() || null
    const invalid = validateFaxFileNameTemplate(template)
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
    const before = await db.query.phoneNumbers.findFirst({ where: eq(phoneNumbers.id, id), columns: { driveFileNameTemplate: true } })
    if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 })
    templateBefore = before.driveFileNameTemplate
  }

  if (isDefault) {
    await db.update(phoneNumbers).set({ isDefault: false })
  }

  const set: Record<string, unknown> = {}
  if (label !== undefined) set.label = label?.trim() || null
  if (isDefault !== undefined) set.isDefault = !!isDefault
  if (deptName !== undefined) set.deptName = deptName?.trim() || null
  if (coverSheetTemplateId !== undefined) set.coverSheetTemplateId = coverSheetTemplateId || null
  if (companyId !== undefined) set.companyId = companyId || null
  if (inboundDriveFolder !== undefined) set.inboundDriveFolder = inboundDriveFolder?.trim() || null
  if (forwardToNumber !== undefined) set.forwardToNumber = forwardToNumber?.trim() || null
  if (notifyEmail !== undefined) set.notifyEmail = notifyEmail?.trim() || null
  if (driveFileNameTemplate !== undefined) set.driveFileNameTemplate = template

  const [row] = await db
    .update(phoneNumbers)
    .set(set)
    .where(eq(phoneNumbers.id, id))
    .returning()

  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (templateBefore !== undefined && templateBefore !== row.driveFileNameTemplate) {
    await audit({
      userId: (session?.user as { id?: string } | undefined)?.id,
      userEmail: session?.user?.email,
      action: "number.drive_file_name_template_changed",
      resourceType: "phone_number",
      resourceId: id,
      meta: { number: row.number, from: templateBefore, to: row.driveFileNameTemplate },
    })
  }
  return NextResponse.json(row)
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const { searchParams } = new URL(req.url)
  const release = searchParams.get("release") === "true"

  const [row] = await db
    .update(phoneNumbers)
    .set({ active: false })
    .where(eq(phoneNumbers.id, id))
    .returning()

  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })

  if (release && row.telnyxNumberId) {
    try {
      await releaseNumber(row.telnyxNumberId)
    } catch {
      // Log but don't fail — number is already deactivated locally
    }
  }

  return NextResponse.json({ ok: true })
}
