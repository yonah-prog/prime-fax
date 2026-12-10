"use client"

import { useEffect, useMemo, useState } from "react"
import { formatUsPhone } from "@/lib/phone"
import { showToast } from "@/components/toast"

interface Folder {
  id: string
  name: string
  link: string
}

interface Line {
  id: string
  number: string
  label: string | null
  company: string | null
  folderId: string | null
  // undefined = Drive couldn't be checked; null = no folder, or the saved folder is gone
  folder?: Folder | null
  legacyFolder: string | null
  received: number
  lastReceived: string | null
}

interface Data {
  configured: boolean
  driveError: string | null
  personalDrives: number
  folders: Folder[]
  lines: Line[]
}

const NO_COMPANY = "No company"

function shortDate(iso: string | null) {
  if (!iso) return ""
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

export default function DriveFolderManager() {
  const [data, setData] = useState<Data | null>(null)
  const [loadError, setLoadError] = useState("")
  const [filter, setFilter] = useState<"all" | "saved" | "unsaved">("all")

  useEffect(() => {
    fetch("/api/drive-folders")
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        setData(await res.json())
      })
      .catch(() => setLoadError("Couldn't load the lines. Refresh to try again."))
  }, [])

  const groups = useMemo(() => {
    if (!data) return []
    const map = new Map<string, Line[]>()
    for (const l of data.lines) {
      if (filter === "saved" && !l.folderId) continue
      if (filter === "unsaved" && l.folderId) continue
      const key = l.company ?? NO_COMPANY
      map.set(key, [...(map.get(key) ?? []), l])
    }
    return [...map.entries()].sort(([a], [b]) => (a === NO_COMPANY ? 1 : b === NO_COMPANY ? -1 : a.localeCompare(b)))
  }, [data, filter])

  if (loadError) return <p className="text-sm text-red-600">{loadError}</p>
  if (!data) return <p className="text-sm text-gray-500">Loading…</p>

  const savedCount = data.lines.filter((l) => l.folderId).length
  const brokenCount = data.lines.filter((l) => l.folderId && l.folder === null).length

  function applySaved(lineIds: string[], folderId: string | null, folder: Folder | null) {
    setData((prev) => {
      if (!prev) return prev
      const folders = folder && !prev.folders.some((f) => f.id === folder.id)
        ? [...prev.folders, folder].sort((a, b) => a.name.localeCompare(b.name))
        : prev.folders
      return {
        ...prev,
        folders,
        lines: prev.lines.map((l) => (lineIds.includes(l.id) ? { ...l, folderId, folder } : l)),
      }
    })
  }

  async function save(lineIds: string[], input: string): Promise<string | null> {
    // One request per line; a new folder name is created by the first and reused by the rest.
    let result: { folderId: string | null; folder: Folder | null } | null = null
    for (const id of lineIds) {
      const res = await fetch(`/api/drive-folders/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder: input }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return body.error ?? "Couldn't save the folder"
      result = body
      // After the first line, pass the resolved folder ID so later lines reuse it.
      if (body.folder?.id) input = body.folder.id
    }
    if (result) applySaved(lineIds, result.folderId, result.folder)
    return null
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="text-sm text-gray-600 space-y-2">
        <p>
          Every fax a line <strong>receives</strong> is saved as a PDF into the Google Drive folder set here. Type a
          folder name: an existing folder with that name is reused, otherwise it&apos;s created. You can also pick a
          folder from the list. Lines with no folder aren&apos;t saved to Drive (the faxes are still in Received Faxes).
        </p>
        <p className="text-xs text-gray-500">Sent faxes are never saved to Drive.</p>
      </div>

      {!data.configured && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          The portal Google Drive account isn&apos;t connected, so no faxes are being saved to Drive. Set
          PORTAL_GOOGLE_CLIENT_ID, PORTAL_GOOGLE_CLIENT_SECRET and PORTAL_GOOGLE_REFRESH_TOKEN on the server.
        </div>
      )}
      {data.driveError && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Couldn&apos;t reach Google Drive to show folder names ({data.driveError}). Saved folders still work.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="text-sm text-gray-700">
          <strong>{savedCount}</strong> of {data.lines.length} lines save faxes to Drive
          {brokenCount > 0 && (
            <span className="text-red-600"> · {brokenCount} point to a folder that no longer works</span>
          )}
        </div>
        <div className="ml-auto inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-xs">
          {(["all", "saved", "unsaved"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1 rounded-md ${filter === f ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-100"}`}
            >
              {f === "all" ? "All lines" : f === "saved" ? "Saved to Drive" : "Not saved"}
            </button>
          ))}
        </div>
      </div>

      <datalist id="drive-folder-options">
        {data.folders.map((f) => (
          <option key={f.id} value={f.name} />
        ))}
      </datalist>

      {groups.map(([company, lines]) => (
        <CompanyGroup
          key={company}
          company={company}
          lines={lines}
          canEdit={data.configured}
          personalDrives={data.personalDrives}
          onSave={save}
        />
      ))}
      {groups.length === 0 && <p className="text-sm text-gray-500">No lines match.</p>}
    </div>
  )
}

function CompanyGroup({
  company,
  lines,
  canEdit,
  personalDrives,
  onSave,
}: {
  company: string
  lines: Line[]
  canEdit: boolean
  personalDrives: number
  onSave: (lineIds: string[], input: string) => Promise<string | null>
}) {
  const [bulkOpen, setBulkOpen] = useState(false)

  return (
    <section className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      <header className="flex items-center gap-3 px-4 py-2.5 bg-gray-50 border-b border-gray-200">
        <h2 className="text-sm font-semibold text-gray-900">{company}</h2>
        <span className="text-xs text-gray-500">
          {lines.length} line{lines.length === 1 ? "" : "s"}
        </span>
        {canEdit && lines.length > 1 && !bulkOpen && (
          <button onClick={() => setBulkOpen(true)} className="ml-auto text-xs text-blue-600 hover:underline">
            Use one folder for all {lines.length} lines
          </button>
        )}
      </header>
      {bulkOpen && (
        <div className="px-4 py-3 border-b border-gray-200 bg-blue-50/50">
          <FolderEditor
            initial=""
            submitLabel={`Save for all ${lines.length} lines`}
            onCancel={() => setBulkOpen(false)}
            onSubmit={async (input) => {
              const err = await onSave(lines.map((l) => l.id), input)
              if (!err) {
                setBulkOpen(false)
                showToast(input ? `Saved for all ${lines.length} ${company} lines` : `Drive saving turned off for ${company}`)
              }
              return err
            }}
          />
        </div>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-500">
            <th className="px-4 py-2 font-medium w-[34%]">Line</th>
            <th className="px-4 py-2 font-medium w-[18%]">Faxes received</th>
            <th className="px-4 py-2 font-medium">Google Drive folder</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <LineRow key={l.id} line={l} canEdit={canEdit} personalDrives={personalDrives} onSave={onSave} />
          ))}
        </tbody>
      </table>
    </section>
  )
}

function LineRow({
  line,
  canEdit,
  personalDrives,
  onSave,
}: {
  line: Line
  canEdit: boolean
  personalDrives: number
  onSave: (lineIds: string[], input: string) => Promise<string | null>
}) {
  const [editing, setEditing] = useState(false)

  return (
    <tr className="border-t border-gray-100 align-top">
      <td className="px-4 py-3">
        <div className="font-mono text-gray-900">{formatUsPhone(line.number)}</div>
        {line.label && <div className="text-xs text-gray-500">{line.label}</div>}
      </td>
      <td className="px-4 py-3 text-gray-700">
        {line.received.toLocaleString()}
        {line.lastReceived && <div className="text-xs text-gray-500">last {shortDate(line.lastReceived)}</div>}
      </td>
      <td className="px-4 py-3">
        {editing ? (
          <FolderEditor
            initial={line.folder?.name ?? ""}
            submitLabel="Save"
            onCancel={() => setEditing(false)}
            onSubmit={async (input) => {
              const err = await onSave([line.id], input)
              if (!err) {
                setEditing(false)
                showToast(input ? "Folder saved" : "Drive saving turned off for this line")
              }
              return err
            }}
          />
        ) : (
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <FolderLabel line={line} />
              {line.legacyFolder && (
                <p className="mt-1 text-xs text-amber-700">
                  Old setting not in use: &ldquo;{line.legacyFolder.length > 60 ? line.legacyFolder.slice(0, 60) + "…" : line.legacyFolder}&rdquo;
                  {personalDrives === 0 ? " (only applies to users who connect their own Google Drive; none have)." : " (per-user Drive copy)."}
                </p>
              )}
            </div>
            {canEdit && (
              <button onClick={() => setEditing(true)} className="shrink-0 text-xs text-blue-600 hover:underline">
                {line.folderId ? "Change" : "Set folder"}
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  )
}

function FolderLabel({ line }: { line: Line }) {
  if (!line.folderId) return <span className="text-gray-400">Not saved to Drive</span>
  if (line.folder === undefined)
    return <span className="text-gray-700 font-mono text-xs">Folder {line.folderId.slice(0, 10)}…</span>
  if (line.folder === null)
    return (
      <span className="text-red-600">
        Folder no longer works (deleted or not writable). Set a new one, or faxes won&apos;t be saved.
      </span>
    )
  return (
    <a href={line.folder.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-blue-700 hover:underline">
      <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" />
      </svg>
      <span className="truncate">{line.folder.name}</span>
    </a>
  )
}

function FolderEditor({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: string
  submitLabel: string
  onSubmit: (input: string) => Promise<string | null>
  onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  async function submit(input: string) {
    setSaving(true)
    setError("")
    const err = await onSubmit(input)
    setSaving(false)
    if (err) setError(err)
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) submit(value.trim())
      }}
      className="space-y-1.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          autoFocus
          list="drive-folder-options"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Folder name, e.g. Faxes – Specialty Infusion"
          className="flex-1 min-w-[16rem] px-3 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          type="submit"
          disabled={saving || !value.trim()}
          className="px-3 py-1.5 bg-blue-600 text-white text-xs font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50"
        >
          {saving ? "Saving…" : submitLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="px-2 py-1.5 text-xs text-gray-600 hover:text-gray-900">
          Cancel
        </button>
        {initial && (
          <button
            type="button"
            onClick={() => submit("")}
            disabled={saving}
            className="px-2 py-1.5 text-xs text-red-600 hover:text-red-700"
          >
            Stop saving to Drive
          </button>
        )}
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </form>
  )
}
