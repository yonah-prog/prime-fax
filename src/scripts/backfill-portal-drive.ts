/**
 * Copies a line's past received faxes into the Drive folders it is ticked into on
 * the Google Drive Folders page. New faxes are copied by the Telnyx webhook; this
 * is for faxes that arrived before the line was ticked.
 *
 * Dry run (lists what it would upload):
 *   npx tsx src/scripts/backfill-portal-drive.ts +16464617700
 * Upload:
 *   npx tsx src/scripts/backfill-portal-drive.ts +16464617700 --apply
 *
 * Names files the way the webhook does (line/company template, else the built-in
 * portal name). Skips trashed faxes and any file whose name is already in the folder,
 * so it is safe to re-run.
 */
import { google } from "googleapis"
import { and, asc, eq, isNull } from "drizzle-orm"
import { db } from "../lib/db"
import { companies, driveFolders, faxes, phoneNumberDriveFolders, phoneNumbers } from "../lib/db/schema"
import { downloadFaxFile } from "../lib/storage"
import { uploadToPortalDrive } from "../lib/portal-drive"
import { effectiveFaxFileNameTemplate, renderFaxFileName } from "../lib/fax-file-name"

const line = process.argv[2]
const apply = process.argv.includes("--apply")
if (!line?.startsWith("+")) {
  console.error("Usage: backfill-portal-drive.ts +1XXXXXXXXXX [--apply]")
  process.exit(1)
}

function driveClient() {
  const auth = new google.auth.OAuth2(process.env.PORTAL_GOOGLE_CLIENT_ID, process.env.PORTAL_GOOGLE_CLIENT_SECRET)
  auth.setCredentials({ refresh_token: process.env.PORTAL_GOOGLE_REFRESH_TOKEN })
  return google.drive({ version: "v3", auth })
}

async function existingNames(folderId: string) {
  const drive = driveClient()
  const names = new Set<string>()
  let pageToken: string | undefined
  do {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: "nextPageToken, files(name)",
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    })
    for (const f of res.data.files ?? []) if (f.name) names.add(f.name)
    pageToken = res.data.nextPageToken ?? undefined
  } while (pageToken)
  return names
}

async function main() {
  console.log(`${apply ? "APPLY" : "DRY RUN"}: backfill ${line}`)
  // downloadFaxFile logs each file URL; keep those out of the output.
  console.log = ((orig) => (...a: unknown[]) => { if (typeof a[0] === "string" && a[0].startsWith("[storage]")) return; orig(...a) })(console.log)

  const num = await db.query.phoneNumbers.findFirst({
    where: eq(phoneNumbers.number, line),
    columns: { id: true, label: true, companyId: true, driveFileNameTemplate: true },
  })
  if (!num) throw new Error(`No line ${line}`)
  const company = num.companyId
    ? await db.query.companies.findFirst({ where: eq(companies.id, num.companyId), columns: { name: true, driveFileNameTemplate: true } })
    : undefined
  const template = effectiveFaxFileNameTemplate(num.driveFileNameTemplate, company?.driveFileNameTemplate)

  const folders = await db
    .select({ name: driveFolders.name, folderId: driveFolders.folderId })
    .from(phoneNumberDriveFolders)
    .innerJoin(driveFolders, eq(driveFolders.id, phoneNumberDriveFolders.driveFolderId))
    .where(eq(phoneNumberDriveFolders.phoneNumberId, num.id))
  if (!folders.length) throw new Error(`${line} is not ticked into any Drive folder`)

  const rows = await db
    .select({ id: faxes.id, fromNumber: faxes.fromNumber, pages: faxes.pages, fileUrl: faxes.fileUrl, createdAt: faxes.createdAt })
    .from(faxes)
    .where(and(eq(faxes.direction, "inbound"), eq(faxes.toNumber, line), isNull(faxes.trashedAt)))
    .orderBy(asc(faxes.createdAt))
  console.log(`Line: ${num.label ?? ""} | company: ${company?.name ?? "none"} | template: ${template ?? "(built-in)"}`)
  console.log(`Faxes (not trashed): ${rows.length} | folders: ${folders.map((f) => f.name).join(", ")}`)

  let uploaded = 0, skipped = 0, failed = 0
  for (const folder of folders) {
    const have = await existingNames(folder.folderId)
    console.log(`\nFolder "${folder.name}": ${have.size} files already there`)
    for (const r of rows) {
      const name = renderFaxFileName(template, {
        destination: "portal", fromNumber: r.fromNumber, toNumber: line, receivedAt: r.createdAt,
        pages: r.pages, companyName: company?.name, lineLabel: num.label, faxId: r.id,
      })
      if (have.has(name)) { skipped++; console.log(`  skip (exists) ${name}`); continue }
      if (!r.fileUrl) { failed++; console.log(`  FAIL (no file) ${r.id}`); continue }
      if (!apply) { console.log(`  would upload ${name}`); continue }
      const buf = await downloadFaxFile(r.fileUrl)
      if (!buf) { failed++; console.log(`  FAIL (download) ${r.id}`); continue }
      try {
        await uploadToPortalDrive(buf, name, folder.folderId)
        uploaded++
        console.log(`  uploaded ${name}`)
      } catch (e) {
        failed++
        console.log(`  FAIL (upload) ${r.id}: ${e instanceof Error ? e.message : e}`)
      }
    }
  }
  console.log(`\nDone. uploaded=${uploaded} skipped=${skipped} failed=${failed}`)
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
