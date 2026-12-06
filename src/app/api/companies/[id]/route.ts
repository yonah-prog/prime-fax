import { db } from "@/lib/db"
import { companies } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin()
  if (error) return error

  const { id } = await params
  const { name, contactInfo } = await req.json()
  const set: Record<string, unknown> = { updatedAt: new Date() }
  if (name !== undefined) {
    if (!name?.trim()) return NextResponse.json({ error: "Name is required" }, { status: 400 })
    set.name = name.trim()
  }
  if (contactInfo !== undefined) set.contactInfo = contactInfo?.trim() || null

  try {
    const [row] = await db.update(companies).set(set).where(eq(companies.id, id)).returning()
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })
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
