import { db } from "@/lib/db"
import { companies, faxes, phoneNumbers, userPhoneNumbers, users } from "@/lib/db/schema"
import { and, asc, count, eq, gte, ilike, inArray, isNull, lte, ne, or, desc, sql } from "drizzle-orm"
import { getFaxAccess } from "@/lib/fax-access"
import FaxTable from "@/components/fax-table"
import AutoRefresh from "@/components/auto-refresh"
import FaxToolbar from "@/components/fax-toolbar"
import Pagination from "@/components/pagination"
import { Suspense } from "react"

export const dynamic = "force-dynamic"

const PER_PAGE = 50

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function buildOrder(sortBy: string) {
  switch (sortBy) {
    case "date_asc": return [asc(faxes.createdAt)]
    case "status": return [asc(faxes.status), desc(faxes.createdAt)]
    case "pages": return [desc(faxes.pages), desc(faxes.createdAt)]
    case "to_number": return [asc(faxes.toNumber), desc(faxes.createdAt)]
    case "from_number": return [asc(faxes.fromNumber), desc(faxes.createdAt)]
    default: return [desc(faxes.createdAt)]
  }
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string; from?: string; to?: string; page?: string
    hideFailed?: string; unread?: string; number?: string; userId?: string; companyId?: string; imageView?: string
    sortBy?: string; showDeleted?: string
  }>
}) {
  const p = await searchParams
  const page = Math.max(1, parseInt(p.page ?? "1"))
  const sortBy = p.sortBy ?? "date_desc"
  const showDeleted = p.showDeleted === "1"

  // Per-user access scoping: staff only see inbound faxes for numbers they're
  // granted, and only if they have inbound viewing permission.
  const access = await getFaxAccess()
  const base = [eq(faxes.direction, "inbound")]
  if (!access.isAdmin) {
    if (!access.canViewInbound || access.numbers.length === 0) base.push(sql`false`)
    else base.push(inArray(faxes.toNumber, access.numbers))
  }
  if (!showDeleted) base.push(isNull(faxes.trashedAt))
  if (p.q) base.push(or(ilike(faxes.fromNumber, `%${p.q}%`), ilike(faxes.fromName, `%${p.q}%`))!)
  if (p.from) base.push(gte(faxes.createdAt, new Date(p.from)))
  if (p.to) { const d = new Date(p.to); d.setDate(d.getDate() + 1); base.push(lte(faxes.createdAt, d)) }
  if (p.hideFailed === "1") base.push(ne(faxes.status, "failed"))
  if (p.unread === "1") base.push(isNull(faxes.readAt))
  // Number view: an explicit number filters to it; "all" shows every number the
  // user can access; with no param, a user who can see more than one number
  // defaults to their assigned main line — unless a user/company filter is
  // active, where that default would silently intersect with the main line.
  const narrowed = !!p.userId || !!p.companyId
  const canSeeMultiple = access.isAdmin || access.numbers.length > 1
  let numberFilter: string | null = null
  if (p.number && p.number !== "all") numberFilter = p.number
  else if (!p.number && !narrowed && access.defaultNumber && canSeeMultiple) numberFilter = access.defaultNumber
  if (numberFilter) base.push(eq(faxes.toNumber, numberFilter))
  // User filter: inbound faxes have no sender user, so "by user" means faxes
  // received on a line assigned to that user — their granted numbers plus their
  // main line (same definition as getFaxAccess). These filters are ANDed onto
  // the access scoping above, so they can only narrow what the viewer sees.
  if (p.userId) {
    if (!UUID_RE.test(p.userId)) base.push(sql`false`)
    else base.push(inArray(
      faxes.toNumber,
      db.select({ number: phoneNumbers.number }).from(phoneNumbers).where(or(
        inArray(
          phoneNumbers.id,
          db.select({ id: userPhoneNumbers.phoneNumberId }).from(userPhoneNumbers).where(eq(userPhoneNumbers.userId, p.userId))
        ),
        sql`${phoneNumbers.id} = (select ${users.assignedNumberId} from ${users} where ${users.id} = ${p.userId})`,
      ))
    ))
  }
  // Company filter: faxes received on any line belonging to that company.
  if (p.companyId) {
    if (!UUID_RE.test(p.companyId)) base.push(sql`false`)
    else base.push(inArray(
      faxes.toNumber,
      db.select({ number: phoneNumbers.number }).from(phoneNumbers).where(eq(phoneNumbers.companyId, p.companyId))
    ))
  }

  const where = and(...base)
  const orderBy = buildOrder(sortBy)

  const [totalRes, failedRes, unreadRes, pagesRes, rows, allIdRows, numbers, allUsers, allCompanies, companyLines] = await Promise.all([
    db.select({ value: count() }).from(faxes).where(where),
    db.select({ value: count() }).from(faxes).where(
      and(eq(faxes.direction, "inbound"), isNull(faxes.trashedAt), eq(faxes.status, "failed"))
    ),
    db.select({ value: count() }).from(faxes).where(
      and(eq(faxes.direction, "inbound"), isNull(faxes.trashedAt), isNull(faxes.readAt))
    ),
    db.select({ value: sql<number>`COALESCE(SUM(${faxes.pages}), 0)::int` }).from(faxes).where(where),
    db.query.faxes.findMany({ where, orderBy, limit: PER_PAGE, offset: (page - 1) * PER_PAGE }),
    db.select({ id: faxes.id }).from(faxes).where(where),
    db.query.phoneNumbers.findMany({ where: eq(phoneNumbers.active, true) }),
    db.query.users.findMany({ columns: { id: true, name: true, email: true }, orderBy: [asc(users.name)] }),
    db.select({ id: companies.id, name: companies.name }).from(companies).orderBy(asc(companies.name)),
    db.select({ number: phoneNumbers.number, companyId: phoneNumbers.companyId }).from(phoneNumbers),
  ])
  const allFaxIds = allIdRows.map((r) => r.id)

  const total = totalRes[0]?.value ?? 0
  const totalFaxPages = pagesRes[0]?.value ?? 0
  const totalPages = Math.ceil(total / PER_PAGE)
  const phoneLabels = Object.fromEntries(numbers.map((n) => [n.number, n.label ?? ""]))
  // Numbers the user may pick from (staff: only their accessible numbers).
  const pickableNumbers = access.isAdmin ? numbers : numbers.filter((n) => access.numbers.includes(n.number))

  // Companies the user may filter by (staff: only those owning a line they can access).
  const accessibleCompanyIds = new Set(
    companyLines.filter((l) => l.companyId && access.numbers.includes(l.number)).map((l) => l.companyId)
  )
  const pickableCompanies = access.isAdmin ? allCompanies : allCompanies.filter((c) => accessibleCompanyIds.has(c.id))

  return (
    <div>
      <AutoRefresh intervalMs={30000} />
      <div className="flex items-baseline gap-3 mb-5">
        <h1 className="text-xl font-semibold text-gray-900">Received Faxes</h1>
        <span className="text-sm text-gray-400 border-l border-gray-200 pl-3">Last 30 Days</span>
      </div>
      <Suspense>
        <FaxToolbar
          failedCount={failedRes[0]?.value ?? 0}
          unreadCount={unreadRes[0]?.value ?? 0}
          total={total}
          totalFaxPages={totalFaxPages}
          showDeletedToggle
          phoneNumbers={pickableNumbers.map((n) => ({ number: n.number, label: n.label }))}
          users={allUsers}
          companies={pickableCompanies}
          faxIds={allFaxIds}
          defaultNumber={access.defaultNumber}
        />
      </Suspense>
      <div className="bg-white rounded-xl border border-gray-200 px-4">
        <FaxTable
          faxes={rows}
          direction="inbound"
          emptyMessage="No received faxes matching your filters."
          phoneLabels={phoneLabels}
          imageView={p.imageView === "1"}
        />
      </div>
      <Suspense><Pagination page={page} totalPages={totalPages} /></Suspense>
    </div>
  )
}
