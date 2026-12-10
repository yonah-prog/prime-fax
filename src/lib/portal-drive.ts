import { google } from "googleapis"
import { Readable } from "stream"

/**
 * Uploads to the shared Google Drive account that patient-messaging-portal uses
 * for signed delivery tickets. That account authorizes with the drive.file scope,
 * so only its own OAuth client can write into folders it created — which is why
 * this uses the portal's client + refresh token (PORTAL_GOOGLE_*), not prime-fax's
 * per-user Google connections.
 */
function getClient() {
  const clientId = process.env.PORTAL_GOOGLE_CLIENT_ID
  const clientSecret = process.env.PORTAL_GOOGLE_CLIENT_SECRET
  const refreshToken = process.env.PORTAL_GOOGLE_REFRESH_TOKEN
  if (!clientId || !clientSecret || !refreshToken) return null
  const client = new google.auth.OAuth2(clientId, clientSecret)
  client.setCredentials({ refresh_token: refreshToken })
  return client
}

/** E.g. +17184435000 → 7184435000 (drops the US country code). */
export function faxLineDigits(e164: string) {
  const d = e164.replace(/\D/g, "")
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d
}

/** Fax_<line>_<YYYY-MM-DD_HHMMSS UTC>_<first 8 of fax id>.pdf — matches the backfill. */
export function portalFaxFileName(toNumber: string, receivedAt: Date, faxId: string) {
  const iso = receivedAt.toISOString() // 2026-11-23T15:30:58.123Z
  const stamp = `${iso.slice(0, 10)}_${iso.slice(11, 19).replace(/:/g, "")}`
  return `Fax_${faxLineDigits(toNumber)}_${stamp}_${faxId.slice(0, 8)}.pdf`
}

export async function uploadToPortalDrive(buf: Buffer, fileName: string, folderId: string, mimeType = "application/pdf") {
  const auth = getClient()
  if (!auth) throw new Error("PORTAL_GOOGLE_CLIENT_ID / _CLIENT_SECRET / _REFRESH_TOKEN not set")
  const drive = google.drive({ version: "v3", auth })
  await drive.files.create({
    requestBody: { name: fileName, parents: [folderId] },
    media: { mimeType, body: Readable.from(buf) },
    fields: "id",
    supportsAllDrives: true,
  })
}

const FOLDER_MIME = "application/vnd.google-apps.folder"

export interface PortalFolder {
  id: string
  name: string
  link: string
}

function folderLink(id: string) {
  return `https://drive.google.com/drive/folders/${id}`
}

export function isPortalDriveConfigured() {
  return getClient() !== null
}

/**
 * What an admin typed into the folder field: a Drive folder link, a bare folder ID,
 * or a folder name. Links look like https://drive.google.com/drive/folders/<id>?usp=…
 * (also /u/0/folders/<id> and ?id=<id>).
 */
export function parseFolderInput(input: string): { id: string } | { name: string } {
  const s = input.trim()
  const fromPath = s.match(/drive\.google\.com\/.*\/folders\/([\w-]{10,})/)
  if (fromPath) return { id: fromPath[1] }
  const fromQuery = s.match(/drive\.google\.com\/.*[?&]id=([\w-]{10,})/)
  if (fromQuery) return { id: fromQuery[1] }
  if (/^[\w-]{25,}$/.test(s)) return { id: s }
  return { name: s }
}

/**
 * Folders the portal account can write into. It authorizes with the drive.file scope,
 * so this lists only folders this app created — the same set uploads can land in.
 */
export async function listPortalFolders(): Promise<PortalFolder[]> {
  const auth = getClient()
  if (!auth) return []
  const drive = google.drive({ version: "v3", auth })
  const out: PortalFolder[] = []
  let pageToken: string | undefined
  do {
    const res = await drive.files.list({
      q: `mimeType='${FOLDER_MIME}' and trashed=false`,
      fields: "nextPageToken, files(id,name)",
      orderBy: "name",
      pageSize: 200,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    })
    for (const f of res.data.files ?? []) if (f.id) out.push({ id: f.id, name: f.name ?? f.id, link: folderLink(f.id) })
    pageToken = res.data.nextPageToken ?? undefined
  } while (pageToken)
  return out
}

/** Name and link of a folder by ID, or null if the portal account can't see it (or it's trashed). */
export async function getPortalFolder(id: string): Promise<PortalFolder | null> {
  const auth = getClient()
  if (!auth) return null
  const drive = google.drive({ version: "v3", auth })
  try {
    const f = await drive.files.get({ fileId: id, fields: "id,name,mimeType,trashed", supportsAllDrives: true })
    if (f.data.mimeType !== FOLDER_MIME || f.data.trashed) return null
    return { id, name: f.data.name ?? id, link: folderLink(id) }
  } catch {
    return null
  }
}

/**
 * Turns the folder field into a folder uploads can actually write to:
 * - a link or ID must be a folder the portal account can already write to;
 * - a name reuses the portal folder with that name, or creates it.
 */
export async function resolvePortalFolder(input: string): Promise<{ folder: PortalFolder } | { error: string }> {
  const auth = getClient()
  if (!auth) return { error: "The portal Google Drive account isn't connected (PORTAL_GOOGLE_* not set)." }
  const parsed = parseFolderInput(input)

  if ("id" in parsed) {
    const folder = await getPortalFolder(parsed.id)
    if (folder) return { folder }
    return {
      error:
        "Faxes can't be saved to that folder: the fax portal's Drive account can only write to folders it created. " +
        "Type a folder name instead and the folder will be created for you.",
    }
  }

  const name = parsed.name
  if (!name) return { error: "Enter a folder name or link." }
  if (name.length > 200) return { error: "Folder name is too long." }
  const existing = (await listPortalFolders()).find((f) => f.name.trim().toLowerCase() === name.toLowerCase())
  if (existing) return { folder: existing }

  const drive = google.drive({ version: "v3", auth })
  const created = await drive.files.create({
    requestBody: { name, mimeType: FOLDER_MIME },
    fields: "id,name",
    supportsAllDrives: true,
  })
  if (!created.data.id) return { error: "Google Drive didn't return the new folder." }
  return { folder: { id: created.data.id, name: created.data.name ?? name, link: folderLink(created.data.id) } }
}
