/**
 * The one place a received fax gets its Google Drive file name.
 *
 * Pure and dependency-free on purpose: the Telnyx webhook, the companies API and
 * the company settings UI (live preview) all import it.
 *
 * A company may set a template such as `{date}_{from10}_{id}`. With no template the
 * name is exactly what each destination used before templates existed, so nothing
 * changes for a company that never sets one.
 */

/**
 * Where the copy is going. The two destinations had different hardcoded names, and
 * each keeps its own when no template is set:
 *  - "drive":  every connected user's own Google Drive (lib/google-drive.ts)
 *  - "portal": the folders on the Google Drive Folders page (lib/portal-drive.ts)
 */
export type FaxFileDestination = "drive" | "portal"

export interface FaxFileNameContext {
  destination?: FaxFileDestination
  /** Sender, as received (normally E.164; may be "Unknown"). */
  fromNumber: string
  /** The receiving line, E.164. */
  toNumber: string
  receivedAt: Date
  pages?: number | null
  companyName?: string | null
  /** The receiving number's label. */
  lineLabel?: string | null
  /** The fax row id (uuid). */
  faxId: string
}

export const FAX_FILE_NAME_TEMPLATE_MAX = 200
export const FAX_FILE_NAME_MAX = 150
export const FAX_FILE_NAME_TIME_ZONE = "America/New_York"

export const FAX_FILE_NAME_TOKENS = [
  { token: "from", description: "Sender's number, digits only (17185550100)" },
  { token: "from10", description: "Sender's number, last 10 digits (7185550100)" },
  { token: "to", description: "Your fax line, digits only (17185550123)" },
  { token: "to10", description: "Your fax line, last 10 digits (7185550123)" },
  { token: "date", description: "Date received, YYYY-MM-DD" },
  { token: "yyyy", description: "Year received, 4 digits" },
  { token: "mm", description: "Month received, 2 digits" },
  { token: "dd", description: "Day received, 2 digits" },
  { token: "time", description: "Time received, 24-hour HHmmss" },
  { token: "pages", description: "Page count" },
  { token: "company", description: "Company name" },
  { token: "line", description: "The fax line's label" },
  { token: "id", description: "Short unique fax ID (8 characters)" },
] as const

export type FaxFileNameToken = (typeof FAX_FILE_NAME_TOKENS)[number]["token"]

const TOKEN_NAMES = new Set<string>(FAX_FILE_NAME_TOKENS.map((t) => t.token))
const TOKEN_RE = /\{([^{}]*)\}/g
const ILLEGAL_RE = /[\\/:*?"<>|]/g
const CONTROL_RE = /[\u0000-\u001f\u007f]/g
// Windows refuses these as a file's base name, whatever the extension.
const RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

function digits(s: string) {
  return s.replace(/\D/g, "")
}

/** Date and time parts in America/New_York. */
function easternParts(at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: FAX_FILE_NAME_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? ""
  return { yyyy: get("year"), mm: get("month"), dd: get("day"), time: `${get("hour")}${get("minute")}${get("second")}` }
}

/**
 * The name each destination used before templates existed (dates in UTC). Kept
 * byte-for-byte: CareTend imports and the Drive backfill depend on these.
 */
export function defaultFaxFileName(ctx: FaxFileNameContext): string {
  const iso = ctx.receivedAt.toISOString() // 2026-11-23T15:30:58.123Z
  if (ctx.destination === "portal") {
    const d = digits(ctx.toNumber)
    const line = d.length === 11 && d.startsWith("1") ? d.slice(1) : d
    const stamp = `${iso.slice(0, 10)}_${iso.slice(11, 19).replace(/:/g, "")}`
    return `Fax_${line}_${stamp}_${ctx.faxId.slice(0, 8)}.pdf`
  }
  return `Inbound-${ctx.fromNumber}-${iso.slice(0, 10)}.pdf`
}

/** An error message for the admin, or null when the template is usable. Blank is valid (use the default). */
export function validateFaxFileNameTemplate(template: string | null | undefined): string | null {
  const t = (template ?? "").trim()
  if (!t) return null
  if (t.length > FAX_FILE_NAME_TEMPLATE_MAX) return `Keep the template to ${FAX_FILE_NAME_TEMPLATE_MAX} characters or fewer.`

  const unknown = new Set<string>()
  const literal = t.replace(TOKEN_RE, (whole, name: string) => {
    if (!TOKEN_NAMES.has(name.trim().toLowerCase())) unknown.add(whole)
    return ""
  })
  if (unknown.size) {
    const list = [...unknown].join(", ")
    return `${list} ${unknown.size === 1 ? "isn't a placeholder" : "aren't placeholders"} this app knows. Pick from the list below.`
  }
  if (/[{}]/.test(literal)) return "Curly braces are only for placeholders such as {date}. Remove the stray { or }."

  const bad = [...new Set(literal.match(ILLEGAL_RE) ?? [])]
  if (bad.length) return `File names can't contain ${bad.join(" ")}`
  if (literal.search(CONTROL_RE) !== -1) return "The template has an invisible control character (a tab or line break). Retype it."
  if (!literal.replace(/\.pdf\s*$/i, "").trim() && t.search(TOKEN_RE) === -1) return "Add some text or a placeholder before .pdf."
  return null
}

/**
 * The template that applies to a line: its own override, else its company's, else
 * null (built-in names). Blank or invalid templates are skipped, so a bad line
 * override falls through to the company's rather than to the default.
 */
export function effectiveFaxFileNameTemplate(
  lineTemplate: string | null | undefined,
  companyTemplate: string | null | undefined,
): string | null {
  for (const candidate of [lineTemplate, companyTemplate]) {
    const t = (candidate ?? "").trim()
    if (t && validateFaxFileNameTemplate(t) === null) return t
  }
  return null
}

function sanitizeBaseName(raw: string): string {
  // Whitespace first, so a tab or line break becomes a space rather than vanishing.
  let s = raw.replace(/\s+/g, " ").replace(CONTROL_RE, "").replace(ILLEGAL_RE, "").replace(/ +/g, " ").trim()
  // Drop any .pdf the template already had (even repeated); exactly one is added back.
  let prev: string
  do {
    prev = s
    s = s.replace(/\.pdf$/i, "").replace(/[. ]+$/, "")
  } while (s !== prev)
  const max = FAX_FILE_NAME_MAX - ".pdf".length
  const chars = Array.from(s)
  if (chars.length > max) s = chars.slice(0, max).join("").replace(/[. ]+$/, "")
  if (RESERVED_RE.test(s)) s = `_${s}`
  return s
}

/**
 * The Drive file name for a received fax. Never throws and never returns an empty
 * name: a blank, invalid or empty-rendering template falls back to the default.
 */
export function renderFaxFileName(template: string | null | undefined, ctx: FaxFileNameContext): string {
  const t = (template ?? "").trim()
  if (!t || validateFaxFileNameTemplate(t) !== null) return defaultFaxFileName(ctx)

  let values: Record<FaxFileNameToken, string>
  try {
    const from = digits(ctx.fromNumber)
    const to = digits(ctx.toNumber)
    const when = easternParts(ctx.receivedAt)
    values = {
      from: from || "unknown",
      from10: from.slice(-10) || "unknown",
      to,
      to10: to.slice(-10),
      date: `${when.yyyy}-${when.mm}-${when.dd}`,
      yyyy: when.yyyy,
      mm: when.mm,
      dd: when.dd,
      time: when.time,
      pages: ctx.pages == null ? "" : String(ctx.pages),
      company: ctx.companyName ?? "",
      line: ctx.lineLabel ?? "",
      id: ctx.faxId.slice(0, 8),
    }
  } catch {
    return defaultFaxFileName(ctx)
  }

  const base = sanitizeBaseName(t.replace(TOKEN_RE, (_whole, name: string) => values[name.trim().toLowerCase() as FaxFileNameToken] ?? ""))
  return base ? `${base}.pdf` : defaultFaxFileName(ctx)
}

/** Made-up fax used for the live preview on the Companies page. */
export function sampleFaxFileNameContext(companyName: string, destination: FaxFileDestination = "drive"): FaxFileNameContext {
  return {
    destination,
    fromNumber: "+17185550100",
    toNumber: "+17185550123",
    receivedAt: new Date("2026-03-09T19:30:58Z"), // 3:30:58 PM Eastern
    pages: 3,
    companyName,
    lineLabel: "Intake",
    faxId: "3f9a1c2e-0000-4000-8000-000000000000",
  }
}
