import { db } from "@/lib/db"
import { companies } from "@/lib/db/schema"
import { uploadToR2 } from "@/lib/storage"
import { toFaxSafeLogo } from "@/lib/fax-logo"
import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { randomUUID } from "crypto"
import { requireAdmin } from "@/lib/require-admin"

const LOGO_EXTENSIONS = ["png", "jpg", "jpeg", "svg", "webp"]
const MAX_BYTES = 10 * 1024 * 1024

// Uploads a company logo. The original is kept; the version drawn on cover
// sheets is converted once here to fax-safe black and white (see fax-logo.ts).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const form = await req.formData()
  const file = form.get("file") as File | null
  if (!file) return NextResponse.json({ error: "Choose a logo file" }, { status: 400 })

  const ext = file.name.split(".").pop()?.toLowerCase() ?? ""
  if (!LOGO_EXTENSIONS.includes(ext)) {
    return NextResponse.json({ error: `Logo must be ${LOGO_EXTENSIONS.join(", ")}` }, { status: 400 })
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Logo must be under 10 MB" }, { status: 400 })

  const source = new Uint8Array(await file.arrayBuffer())
  const faxSafe = await toFaxSafeLogo(source)
  if (!faxSafe) {
    return NextResponse.json({ error: "Couldn't read that image, or it has nothing visible on a white page" }, { status: 400 })
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_")
  const stem = `companies/${id}/${randomUUID()}`
  const logoSourceUrl = await uploadToR2(Buffer.from(source), `${stem}-${safeName}`, file.type || "application/octet-stream")
  const logoUrl = await uploadToR2(Buffer.from(faxSafe), `${stem}-fax.png`, "image/png")

  const [row] = await db
    .update(companies)
    .set({ logoUrl, logoSourceUrl, updatedAt: new Date() })
    .where(eq(companies.id, id))
    .returning()
  if (!row) return NextResponse.json({ error: "Company not found" }, { status: 404 })
  return NextResponse.json(row)
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const [row] = await db
    .update(companies)
    .set({ logoUrl: null, logoSourceUrl: null, updatedAt: new Date() })
    .where(eq(companies.id, id))
    .returning()
  if (!row) return NextResponse.json({ error: "Company not found" }, { status: 404 })
  return NextResponse.json(row)
}
