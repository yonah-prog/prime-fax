import { auth } from "@/auth"
import { db } from "@/lib/db"
import { companies } from "@/lib/db/schema"
import { asc, sql } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"

export async function GET() {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const rows = await db
    .select({
      id: companies.id,
      name: companies.name,
      logoUrl: companies.logoUrl,
      logoSourceUrl: companies.logoSourceUrl,
      contactInfo: companies.contactInfo,
      driveFileNameTemplate: companies.driveFileNameTemplate,
      lineCount: sql<number>`(SELECT COUNT(*) FROM phone_numbers WHERE phone_numbers.company_id = ${companies.id} AND phone_numbers.active)::int`,
    })
    .from(companies)
    .orderBy(asc(companies.name))
  return NextResponse.json(rows)
}

export async function POST(req: Request) {
  const { error } = await requireAdmin()
  if (error) return error

  const { name, contactInfo } = await req.json()
  if (!name?.trim()) return NextResponse.json({ error: "Name is required" }, { status: 400 })

  const [row] = await db
    .insert(companies)
    .values({ name: name.trim(), contactInfo: contactInfo?.trim() || null })
    .onConflictDoNothing({ target: companies.name })
    .returning()
  if (!row) return NextResponse.json({ error: "A company with that name already exists" }, { status: 409 })
  return NextResponse.json(row, { status: 201 })
}
