import { auth } from "@/auth"
import { db } from "@/lib/db"
import { companies, phoneNumbers } from "@/lib/db/schema"
import { generateCoverSheet } from "@/lib/cover-sheet"
import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"

// A sample cover sheet for a company, so its letterhead can be checked
// without sending anything.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const company = await db.query.companies.findFirst({ where: eq(companies.id, id) })
  if (!company) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const line = await db.query.phoneNumbers.findFirst({ where: eq(phoneNumbers.companyId, id) })

  let logoBytes: Uint8Array | null = null
  if (company.logoUrl) {
    const res = await fetch(company.logoUrl).catch(() => null)
    if (res?.ok) logoBytes = new Uint8Array(await res.arrayBuffer())
  }

  const pdf = await generateCoverSheet({
    fromName: company.name,
    fromNumber: line ? line.number : "(000) 000-0000",
    companyName: company.name,
    contactInfo: company.contactInfo ?? "",
    recipientName: "Sample Recipient",
    toNumber: "(000) 000-0000",
    subject: "Sample cover sheet",
    message: "This is a preview of the cover sheet faxes from this company will use.",
    date: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
    pages: 1,
    logoBytes,
  })

  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="cover-preview.pdf"`,
      "Cache-Control": "no-store",
    },
  })
}
