import { db } from "@/lib/db"
import { companies, faxes, phoneNumbers, users } from "@/lib/db/schema"
import { and, asc, count, eq, isNotNull, max } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { getPortalFolder, isPortalDriveConfigured, listPortalFolders, type PortalFolder } from "@/lib/portal-drive"

/**
 * Where each line's received faxes are saved in Google Drive: every active line with its
 * portal Drive folder (resolved to a name and link), plus the folders an admin can pick.
 */
export async function GET() {
  const { error } = await requireAdmin()
  if (error) return error

  const lines = await db
    .select({
      id: phoneNumbers.id,
      number: phoneNumbers.number,
      label: phoneNumbers.label,
      company: companies.name,
      folderId: phoneNumbers.portalDriveFolderId,
      legacyFolder: phoneNumbers.inboundDriveFolder,
    })
    .from(phoneNumbers)
    .leftJoin(companies, eq(companies.id, phoneNumbers.companyId))
    .where(eq(phoneNumbers.active, true))
    .orderBy(asc(companies.name), asc(phoneNumbers.label), asc(phoneNumbers.number))

  const stats = await db
    .select({ number: faxes.toNumber, received: count(), lastReceived: max(faxes.createdAt) })
    .from(faxes)
    .where(eq(faxes.direction, "inbound"))
    .groupBy(faxes.toNumber)
  const statsByNumber = new Map(stats.map((s) => [s.number, s]))

  const [{ value: personalDrives }] = await db
    .select({ value: count() })
    .from(users)
    .where(and(isNotNull(users.googleRefreshToken)))

  const configured = isPortalDriveConfigured()
  let folders: PortalFolder[] = []
  let driveError: string | null = null
  const byId = new Map<string, PortalFolder | null>()
  if (configured) {
    try {
      folders = await listPortalFolders()
      for (const f of folders) byId.set(f.id, f)
      // A saved ID that isn't in the list (e.g. trashed, or from another account) — look it up directly.
      const unknown = [...new Set(lines.map((l) => l.folderId?.trim()).filter((id): id is string => !!id && !byId.has(id)))]
      await Promise.all(unknown.map(async (id) => byId.set(id, await getPortalFolder(id))))
    } catch (e) {
      driveError = e instanceof Error ? e.message : String(e)
    }
  }

  return NextResponse.json({
    configured,
    driveError,
    personalDrives,
    folders,
    lines: lines.map((l) => {
      const id = l.folderId?.trim() || null
      const s = statsByNumber.get(l.number)
      return {
        id: l.id,
        number: l.number,
        label: l.label,
        company: l.company,
        folderId: id,
        // undefined = couldn't check Drive; null = Drive says the folder is gone or not writable
        folder: id ? (byId.has(id) ? byId.get(id) : undefined) : null,
        legacyFolder: l.legacyFolder?.trim() || null,
        received: s?.received ?? 0,
        lastReceived: s?.lastReceived ?? null,
      }
    }),
  })
}
