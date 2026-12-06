import { db } from "@/lib/db"
import { companies, coverSheetTemplates, phoneNumbers } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { generateCoverSheet } from "@/lib/cover-sheet"
import { renderTrdxToPdf } from "@/lib/trdx"
import { toE164 } from "@/lib/phone"

/** The company that owns a sending line, if the line is linked to one. */
async function companyForLine(fromNumber: string) {
  const e164 = toE164(fromNumber) ?? fromNumber
  if (!e164) return null
  const [row] = await db
    .select({ name: companies.name, logoUrl: companies.logoUrl, contactInfo: companies.contactInfo })
    .from(phoneNumbers)
    .innerJoin(companies, eq(companies.id, phoneNumbers.companyId))
    .where(eq(phoneNumbers.number, e164))
    .limit(1)
  return row ?? null
}

export interface CoverInput {
  coverSheetTemplateId?: string | null
  fromName: string
  fromNumber: string
  recipientName: string
  toNumber: string
  subject: string
  coverSheetMessage: string
  contactInfo: string
  date: string
  /** Total pages of the fax INCLUDING the cover sheet, rendered as "# of Pages". */
  pageCount?: number | null
}

export interface CoverResult {
  coverBytes: Uint8Array
  // Fields after applying any template overrides — used for storing the fax row.
  resolvedFromName: string
  coverSheetMessage: string
  contactInfo: string
}

/**
 * Builds the cover-sheet PDF for a fax, shared by the send and preview routes so
 * the preview is exactly what gets sent. A template's uploaded design file is
 * preferred (PDF used as-is, TRDX rendered in-process); otherwise the standard
 * cover sheet is generated from the text fields.
 *
 * The generated sheet's letterhead comes from the sending line's company: its
 * logo, or its name as text when it has no logo. A template's own logo, if
 * set, takes precedence. Lines with no company use the sender name as text.
 */
export async function buildCoverSheet(input: CoverInput): Promise<CoverResult> {
  let resolvedFromName = input.fromName
  let coverSheetMessage = input.coverSheetMessage
  let contactInfo = input.contactInfo

  let coverTemplate: typeof coverSheetTemplates.$inferSelect | null = null
  if (input.coverSheetTemplateId) {
    coverTemplate = (await db.query.coverSheetTemplates.findFirst({
      where: eq(coverSheetTemplates.id, input.coverSheetTemplateId),
    })) ?? null
    if (coverTemplate) {
      if (coverTemplate.fromName) resolvedFromName = coverTemplate.fromName
      if (coverTemplate.coverSheetMessage) coverSheetMessage = coverTemplate.coverSheetMessage
      if (coverTemplate.contactInfo) contactInfo = coverTemplate.contactInfo
    }
  }

  const company = await companyForLine(input.fromNumber).catch(() => null)
  if (!contactInfo && company?.contactInfo) contactInfo = company.contactInfo

  let coverBytes: Uint8Array | null = null
  if (coverTemplate?.fileUrl) {
    try {
      const res = await fetch(coverTemplate.fileUrl)
      if (res.ok) {
        const designBytes = new Uint8Array(await res.arrayBuffer())
        const ext = (coverTemplate.fileName ?? "").split(".").pop()?.toLowerCase()
        const isPdf = ext === "pdf" || (res.headers.get("content-type") ?? "").includes("pdf")
        if (isPdf) {
          coverBytes = designBytes
        } else if (ext === "trdx" || ext === "xml") {
          // Fetch the template's logo (if any) and pass as a base64 data URL so
          // TRDX templates with a PictureBox =Parameters.logoImage.Value can render it.
          let logoImage = ""
          if (coverTemplate?.logoUrl) {
            try {
              const lr = await fetch(coverTemplate.logoUrl)
              if (lr.ok) {
                const mime = lr.headers.get("content-type") ?? "image/png"
                const buf = Buffer.from(await lr.arrayBuffer())
                logoImage = `data:${mime};base64,${buf.toString("base64")}`
              }
            } catch { /* leave empty */ }
          }
          coverBytes = await renderTrdxToPdf(Buffer.from(designBytes).toString("utf-8"), {
            recipientName: input.recipientName, recipient: input.recipientName, toName: input.recipientName,
            toNumber: input.toNumber, toFax: input.toNumber, faxNumber: input.toNumber,
            fromName: resolvedFromName, from: resolvedFromName, sender: resolvedFromName,
            fromNumber: input.fromNumber, fromFax: input.fromNumber,
            subject: input.subject,
            message: coverSheetMessage, coverSheetMessage, body: coverSheetMessage,
            contactInfo, contact: contactInfo,
            date: input.date,
            pages: input.pageCount ? String(input.pageCount) : "",
            pageCount: input.pageCount ? String(input.pageCount) : "",
            logoImage,
          })
        }
      }
    } catch {
      coverBytes = null // fall back below
    }
  }

  if (!coverBytes) {
    // Letterhead logo: the template's own logo if it has one, else the company's.
    let logoBytes: Uint8Array | null = null
    const logoUrl = coverTemplate?.logoUrl || company?.logoUrl
    if (logoUrl) {
      try {
        const res = await fetch(logoUrl)
        if (res.ok) logoBytes = new Uint8Array(await res.arrayBuffer())
      } catch {
        logoBytes = null
      }
    }

    coverBytes = await generateCoverSheet({
      fromName: resolvedFromName,
      fromNumber: input.fromNumber,
      recipientName: input.recipientName,
      toNumber: input.toNumber,
      subject: input.subject,
      message: coverSheetMessage,
      contactInfo,
      date: input.date,
      pages: input.pageCount ?? null,
      logoBytes,
      companyName: company?.name ?? null,
    })
  }

  return { coverBytes, resolvedFromName, coverSheetMessage, contactInfo }
}
