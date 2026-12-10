import { db } from "@/lib/db"
import { companies, driveFolders, faxes, phoneNumberDriveFolders, phoneNumbers, users } from "@/lib/db/schema"
import { asc, count, eq, isNotNull, max } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { audit } from "@/lib/audit"
import {
  createPortalFolder,
  getPortalFolder,
  isPortalDriveConfigured,
  parseFolderInput,
} from "@/lib/portal-drive"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * The Google Drive Folders page: the known Drive folders received faxes can be saved
 * to, and every active line with the folders it's checked into.
 */
export async function GET() {
  const { error } = await requireAdmin()
  if (error) return error

  const [folders, links, lines, stats, [{ value: personalDrives }]] = await Promise.all([
    db.select().from(driveFolders).orderBy(asc(driveFolders.name)),
    db.select({ lineId: phoneNumberDriveFolders.phoneNumberId, folderId: phoneNumberDriveFolders.driveFolderId }).from(phoneNumberDriveFolders),
    db
      .select({
        id: phoneNumbers.id,
        number: phoneNumbers.number,
        label: phoneNumbers.label,
        company: companies.name,
        legacyFolder: phoneNumbers.inboundDriveFolder,
        forwardTo: phoneNumbers.forwardToNumber,
      })
      .from(phoneNumbers)
      .leftJoin(companies, eq(companies.id, phoneNumbers.companyId))
      .where(eq(phoneNumbers.active, true))
      .orderBy(asc(companies.name), asc(phoneNumbers.label), asc(phoneNumbers.number)),
    db
      .select({ number: faxes.toNumber, received: count(), lastReceived: max(faxes.createdAt) })
      .from(faxes)
      .where(eq(faxes.direction, "inbound"))
      .groupBy(faxes.toNumber),
    db.select({ value: count() }).from(users).where(isNotNull(users.googleRefreshToken)),
  ])

  const configured = isPortalDriveConfigured()
  // Look each folder up in Drive: its real name, and whether uploads can still reach it.
  const driveInfo = new Map<string, { driveName: string | null; writable: boolean | null }>()
  let driveError: string | null = null
  if (configured) {
    try {
      await Promise.all(
        folders.map(async (f) => {
          const found = await getPortalFolder(f.folderId)
          driveInfo.set(f.id, { driveName: found?.name ?? null, writable: !!found })
        }),
      )
    } catch (e) {
      driveError = e instanceof Error ? e.message : String(e)
    }
  }

  const statsByNumber = new Map(stats.map((s) => [s.number, s]))
  const lineNumbers = new Map(lines.map((l) => [l.id, l.number]))
  const folderIdsByLine = new Map<string, string[]>()
  for (const l of links) folderIdsByLine.set(l.lineId, [...(folderIdsByLine.get(l.lineId) ?? []), l.folderId])
  const lineByNumber = new Map(lines.map((l) => [l.number, l]))

  return NextResponse.json({
    configured,
    driveError,
    personalDrives,
    folders: folders.map((f) => ({
      id: f.id,
      name: f.name,
      purpose: f.purpose,
      sharedWith: f.sharedWith,
      link: `https://drive.google.com/drive/folders/${f.folderId}`,
      driveName: driveInfo.get(f.id)?.driveName ?? null,
      // null = couldn't check Drive
      writable: driveInfo.has(f.id) ? driveInfo.get(f.id)!.writable : null,
      lineCount: links.filter((l) => l.folderId === f.id && lineNumbers.has(l.lineId)).length,
    })),
    lines: lines.map((l) => {
      const s = statsByNumber.get(l.number)
      const fwd = l.forwardTo ? lineByNumber.get(l.forwardTo) : undefined
      return {
        id: l.id,
        number: l.number,
        label: l.label,
        company: l.company,
        folderIds: folderIdsByLine.get(l.id) ?? [],
        legacyFolder: l.legacyFolder?.trim() || null,
        // Auto-forwarded to another of our lines: its faxes also land wherever that line saves.
        forwardsTo: fwd ? { number: fwd.number, label: fwd.label, folderIds: folderIdsByLine.get(fwd.id) ?? [] } : null,
        received: s?.received ?? 0,
        lastReceived: s?.lastReceived ?? null,
      }
    }),
  })
}

/**
 * Add a known folder. Body:
 *   { name, purpose?, mode: "create", shareWith? }  — create it in the portal Drive (recommended)
 *   { name, purpose?, mode: "existing", link }       — a folder the portal Drive can already write to
 */
export async function POST(req: Request) {
  const { session, error } = await requireAdmin()
  if (error) return error

  const body = await req.json().catch(() => ({}))
  const name = typeof body.name === "string" ? body.name.trim() : ""
  const purpose = typeof body.purpose === "string" ? body.purpose.trim() || null : null
  const shareWith = typeof body.shareWith === "string" ? body.shareWith.trim().toLowerCase() || null : null
  if (!name) return NextResponse.json({ error: "Give the folder a name." }, { status: 400 })
  if (name.length > 120) return NextResponse.json({ error: "Name is too long." }, { status: 400 })
  if (shareWith && !EMAIL_RE.test(shareWith)) return NextResponse.json({ error: "Enter a valid email to share with." }, { status: 400 })
  if (!isPortalDriveConfigured()) return NextResponse.json({ error: "The portal Google Drive account isn't connected." }, { status: 400 })

  const dupe = await db.query.driveFolders.findFirst({ where: eq(driveFolders.name, name) })
  if (dupe) return NextResponse.json({ error: "There's already a folder with that name." }, { status: 409 })

  let folderId: string
  try {
    if (body.mode === "existing") {
      const parsed = parseFolderInput(typeof body.link === "string" ? body.link : "")
      if (!("id" in parsed)) return NextResponse.json({ error: "Paste the folder's Google Drive link." }, { status: 400 })
      const found = await getPortalFolder(parsed.id)
      if (!found)
        return NextResponse.json(
          {
            error:
              "The fax system can't write to that folder: it can only write to folders it created. Choose \"Create a new folder\" " +
              "and share it with the account that needs the faxes.",
          },
          { status: 400 },
        )
      folderId = found.id
    } else {
      folderId = (await createPortalFolder(name, shareWith)).id
    }
  } catch (e) {
    console.error("Drive folder create failed:", e)
    return NextResponse.json({ error: "Google Drive didn't respond. Try again in a minute." }, { status: 502 })
  }

  const taken = await db.query.driveFolders.findFirst({ where: eq(driveFolders.folderId, folderId) })
  if (taken) return NextResponse.json({ error: `That folder is already listed as "${taken.name}".` }, { status: 409 })

  const [row] = await db
    .insert(driveFolders)
    .values({ name, purpose, folderId, sharedWith: body.mode === "existing" ? null : shareWith })
    .returning()
  await audit({
    userId: (session?.user as { id?: string } | undefined)?.id,
    userEmail: session?.user?.email,
    action: "drive_folder.created",
    resourceType: "drive_folder",
    resourceId: row.id,
    meta: { name, folderId, sharedWith: row.sharedWith, mode: body.mode === "existing" ? "existing" : "create" },
  })
  return NextResponse.json(row, { status: 201 })
}
