import { google } from "googleapis"
import { Readable } from "stream"
import { defaultFaxFileName } from "./fax-file-name"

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

/**
 * Fax_<line>_<YYYY-MM-DD_HHMMSS UTC>_<first 8 of fax id>.pdf — matches the backfill.
 * @deprecated Name files with renderFaxFileName (lib/fax-file-name.ts), which applies
 * the company's template and falls back to this name. Kept for scripts.
 */
export function portalFaxFileName(toNumber: string, receivedAt: Date, faxId: string) {
  return defaultFaxFileName({ destination: "portal", fromNumber: "", toNumber, receivedAt, faxId })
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
 * Creates a folder in the portal Drive account and, optionally, gives another Google
 * account edit access, e.g. the account that picks faxes up into a CareTend queue.
 * The folder is created by this app, so uploads (drive.file scope) can write to it.
 */
export async function createPortalFolder(name: string, shareWith?: string | null): Promise<PortalFolder> {
  const auth = getClient()
  if (!auth) throw new Error("The portal Google Drive account isn't connected (PORTAL_GOOGLE_* not set).")
  const drive = google.drive({ version: "v3", auth })
  const created = await drive.files.create({
    requestBody: { name, mimeType: FOLDER_MIME },
    fields: "id,name",
    supportsAllDrives: true,
  })
  const id = created.data.id
  if (!id) throw new Error("Google Drive didn't return the new folder.")
  if (shareWith) {
    await drive.permissions.create({
      fileId: id,
      requestBody: { type: "user", role: "writer", emailAddress: shareWith },
      sendNotificationEmail: false,
      supportsAllDrives: true,
    })
  }
  return { id, name: created.data.name ?? name, link: folderLink(id) }
}

/** Uploads a received fax into every folder; one failing folder doesn't stop the others. */
export async function uploadToPortalFolders(buf: Buffer, fileName: string, folderIds: string[], mimeType = "application/pdf") {
  const results = await Promise.allSettled(folderIds.map((id) => uploadToPortalDrive(buf, fileName, id, mimeType)))
  return results.map((r, i) => ({ folderId: folderIds[i], ok: r.status === "fulfilled", error: r.status === "rejected" ? String(r.reason?.message ?? r.reason) : null }))
}
