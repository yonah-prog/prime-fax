import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib"
import { LOGO_BOX, toFaxSafeLogo } from "@/lib/fax-logo"
import { formatUsPhone } from "@/lib/phone"

export interface CoverSheetOptions {
  fromName: string
  fromNumber: string
  recipientName: string
  toNumber: string
  subject: string
  message: string
  contactInfo: string
  date: string
  /** Optional logo (PNG, JPEG, SVG or WebP) for the letterhead; made fax-safe here. */
  logoBytes?: Uint8Array | null
  /** Letterhead text when there is no logo; defaults to fromName. */
  companyName?: string | null
  /** Total pages of the fax INCLUDING this cover sheet. Rendered as "# of Pages". */
  pages?: number | null
}

// The HIPAA confidentiality notice printed on every generated cover sheet.
export const CONFIDENTIALITY_NOTICE =
  "This fax contains confidential information intended only for the designated recipient(s). " +
  "If you received this fax in error, please notify the sender immediately and destroy all copies. " +
  "Do not disclose, copy, or distribute without authorization. (45 CFR 164.530)"


// StandardFonts.Helvetica is WinAnsi-encoded and throws on characters it can't
// represent (emoji, CJK, smart quotes, etc.). Normalize common typographic
// characters and strip anything still outside the printable Latin-1 range so a
// stray character in a name/subject/message never 500s a fax send.
function toWinAnsi(text: string): string {
  return (text ?? "")
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/ /g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "")
}

// Greedy word-wrap to a max width; returns the wrapped lines.
function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = toWinAnsi(text).split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ""
  for (const word of words) {
    const test = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(test, size) > maxWidth && current) {
      lines.push(current)
      current = word
    } else {
      current = test
    }
  }
  if (current) lines.push(current)
  return lines
}

// Fax-safe palette: a fax is a 1-bit image, so everything is solid black on
// white. No greys, no tints, no hairlines (rules are >= 1pt, ~3px at 200 dpi).
const INK = rgb(0, 0, 0)

function drawRightAligned(page: PDFPage, text: string, right: number, y: number, font: PDFFont, size: number) {
  const t = toWinAnsi(text)
  page.drawText(t, { x: right - font.widthOfTextAtSize(t, size), y, font, size, color: INK })
}

// Largest size (<= max) at which the text fits on one line in maxWidth.
function fitSize(text: string, font: PDFFont, max: number, min: number, maxWidth: number): number {
  let size = max
  while (size > min && font.widthOfTextAtSize(toWinAnsi(text), size) > maxWidth) size -= 0.5
  return size
}

/**
 * The standard fax cover sheet. Layout, top to bottom:
 *   letterhead  — company logo (or a typeset wordmark when there is none) in a
 *                 fixed 3.5in x 0.83in box, sender contact lines beneath it,
 *                 "FAX" set large on the right; closed by a 3pt rule
 *   fields grid — TO / FROM, DATE / PAGES, RE, in 1pt ruled cells
 *   message     — ruled box filling the remaining space
 *   notice      — HIPAA confidentiality notice in a ruled box at the foot
 */
export async function generateCoverSheet(opts: CoverSheetOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792]) // Letter
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  const { width, height } = page.getSize()
  const margin = 50
  const right = width - margin
  const contentWidth = width - margin * 2
  const top = height - 44

  // ── Letterhead ──────────────────────────────────────────────────────────
  let logo: PDFImage | null = null
  if (opts.logoBytes && opts.logoBytes.length) {
    const faxSafe = await toFaxSafeLogo(opts.logoBytes)
    if (faxSafe) logo = await doc.embedPng(faxSafe).catch(() => null)
  }

  const headTop = top
  let headBottom: number
  if (logo) {
    // Fit inside the box, never upscaled past the 300 dpi source, bottom-aligned
    // so every company's mark sits on the same baseline.
    const scale = Math.min(LOGO_BOX.width / logo.width, LOGO_BOX.height / logo.height)
    const w = logo.width * scale, h = logo.height * scale
    page.drawImage(logo, { x: margin, y: headTop - LOGO_BOX.height, width: w, height: h })
    headBottom = headTop - LOGO_BOX.height
  } else {
    // Typeset wordmark from the sender name, so logo-less lines still carry a
    // clear letterhead instead of an empty corner.
    const name = (opts.companyName || opts.fromName || "").toUpperCase()
    const size = fitSize(name, bold, 24, 14, LOGO_BOX.width + 60)
    page.drawText(toWinAnsi(name), { x: margin, y: headTop - LOGO_BOX.height + 8, font: bold, size, color: INK })
    headBottom = headTop - LOGO_BOX.height
  }

  // Sender contact lines under the mark (address / phone / fax / website).
  let cy = headBottom - 14
  const contactLines = (opts.contactInfo || "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3)
  for (const l of contactLines) {
    page.drawText(toWinAnsi(l), { x: margin, y: cy, font, size: 9.5, color: INK })
    cy -= 12.5
  }

  // "FAX" mark, top right, aligned to the logo box.
  drawRightAligned(page, "FAX", right, headTop - 40, bold, 46)
  drawRightAligned(page, "COVER SHEET", right, headTop - LOGO_BOX.height + 6, bold, 10)

  let y = Math.min(cy + 4, headBottom - 8) - 8
  page.drawRectangle({ x: margin, y: y - 3, width: contentWidth, height: 3, color: INK })
  y -= 3 + 14

  // ── Fields grid ─────────────────────────────────────────────────────────
  const RULE = 1
  const colW = contentWidth / 2
  const label = (text: string, x: number, ty: number) =>
    page.drawText(text, { x, y: ty, font: bold, size: 8.5, color: INK })
  const cell = (x: number, cTop: number, w: number, h: number) =>
    page.drawRectangle({ x, y: cTop - h, width: w, height: h, borderColor: INK, borderWidth: RULE })

  // Row 1: TO | FROM
  const r1H = 62
  cell(margin, y, colW, r1H)
  cell(margin + colW, y, colW, r1H)
  const party = (x: number, title: string, name: string, fax: string) => {
    label(title, x + 10, y - 14)
    const nm = toWinAnsi(name || "-")
    const size = fitSize(nm, bold, 14, 10, colW - 20)
    page.drawText(nm, { x: x + 10, y: y - 33, font: bold, size, color: INK })
    page.drawText(toWinAnsi(`Fax: ${fax ? formatUsPhone(fax) : "-"}`), { x: x + 10, y: y - 51, font, size: 11.5, color: INK })
  }
  party(margin, "TO", opts.recipientName, opts.toNumber)
  party(margin + colW, "FROM", opts.fromName, opts.fromNumber)
  y -= r1H

  // Row 2: DATE | PAGES
  const r2H = 40
  cell(margin, y, colW, r2H)
  cell(margin + colW, y, colW, r2H)
  label("DATE", margin + 10, y - 14)
  page.drawText(toWinAnsi(opts.date || ""), { x: margin + 10, y: y - 31, font, size: 11.5, color: INK })
  label("PAGES (INCLUDING COVER)", margin + colW + 10, y - 14)
  page.drawText(opts.pages && opts.pages > 0 ? String(opts.pages) : "", {
    x: margin + colW + 10, y: y - 31, font: bold, size: 12.5, color: INK,
  })
  y -= r2H

  // Row 3: RE (subject), full width
  const r3H = 40
  cell(margin, y, contentWidth, r3H)
  label("RE", margin + 10, y - 14)
  const subj = wrapText(opts.subject || "", bold, 12, contentWidth - 20)[0] ?? ""
  page.drawText(subj, { x: margin + 10, y: y - 31, font: bold, size: 12, color: INK })
  y -= r3H + 14

  // ── Confidentiality notice (anchored at the foot) ──────────────────────
  const noticeSize = 8.5
  const noticeLines = wrapText(CONFIDENTIALITY_NOTICE, font, noticeSize, contentWidth - 24)
  const noticeH = 30 + noticeLines.length * (noticeSize + 2.5)
  const noticeBottom = 40
  const noticeTop = noticeBottom + noticeH

  // ── Message box — fills the space down to the notice ───────────────────
  const msgTop = y
  const msgH = Math.max(80, msgTop - (noticeTop + 14))
  cell(margin, msgTop, contentWidth, msgH)
  label("MESSAGE", margin + 10, msgTop - 14)
  let my = msgTop - 34
  for (const para of (opts.message || "").split("\n")) {
    for (const l of para.trim() ? wrapText(para, font, 11.5, contentWidth - 20) : [""]) {
      if (my < msgTop - msgH + 10) break
      page.drawText(l, { x: margin + 10, y: my, font, size: 11.5, color: INK })
      my -= 15.5
    }
  }

  page.drawRectangle({
    x: margin, y: noticeBottom, width: contentWidth, height: noticeH, borderColor: INK, borderWidth: 1.5,
  })
  page.drawText("CONFIDENTIALITY NOTICE", { x: margin + 12, y: noticeTop - 16, font: bold, size: 9, color: INK })
  let ny = noticeTop - 29
  for (const l of noticeLines) {
    page.drawText(l, { x: margin + 12, y: ny, font, size: noticeSize, color: INK })
    ny -= noticeSize + 2.5
  }

  return doc.save()
}

export async function prependCoverSheet(coverBytes: Uint8Array, docBytes: Uint8Array): Promise<Uint8Array> {
  const cover = await PDFDocument.load(coverBytes, { ignoreEncryption: true })
  const doc = await PDFDocument.load(docBytes, { ignoreEncryption: true })
  const merged = await PDFDocument.create()

  const coverPages = await merged.copyPages(cover, cover.getPageIndices())
  coverPages.forEach((p) => merged.addPage(p))

  const docPages = await merged.copyPages(doc, doc.getPageIndices())
  docPages.forEach((p) => merged.addPage(p))

  return merged.save()
}
