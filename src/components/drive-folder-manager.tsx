"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { formatUsPhone } from "@/lib/phone"
import { showToast } from "@/components/toast"

interface Folder {
  id: string
  name: string
  purpose: string | null
  sharedWith: string | null
  link: string
  driveName: string | null
  writable: boolean | null
  lineCount: number
}

interface Line {
  id: string
  number: string
  label: string | null
  company: string | null
  folderIds: string[]
  legacyFolder: string | null
  forwardsTo: { number: string; label: string | null; folderIds: string[] } | null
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

async function fetchData(): Promise<Data> {
  const res = await fetch("/api/drive-folders")
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

export default function DriveFolderManager() {
  const [data, setData] = useState<Data | null>(null)
  const [loadError, setLoadError] = useState("")
  const [filter, setFilter] = useState<"all" | "saved" | "unsaved">("all")

  useEffect(() => {
    fetchData()
      .then(setData)
      .catch(() => setLoadError("Couldn't load the lines. Refresh to try again."))
  }, [])

  async function reload() {
    try {
      setData(await fetchData())
    } catch {
      showToast("Couldn't refresh the page data", "error")
    }
  }

  const groups = useMemo(() => {
    if (!data) return []
    const map = new Map<string, Line[]>()
    for (const l of data.lines) {
      if (filter === "saved" && !l.folderIds.length) continue
      if (filter === "unsaved" && l.folderIds.length) continue
      const key = l.company ?? NO_COMPANY
      map.set(key, [...(map.get(key) ?? []), l])
    }
    return [...map.entries()].sort(([a], [b]) => (a === NO_COMPANY ? 1 : b === NO_COMPANY ? -1 : a.localeCompare(b)))
  }, [data, filter])

  if (loadError) return <p className="text-sm text-red-600">{loadError}</p>
  if (!data) return <p className="text-sm text-gray-500">Loading…</p>

  const savedCount = data.lines.filter((l) => l.folderIds.length).length

  /** Save one or more lines' checkboxes. Optimistic; rolls back on failure. */
  async function setLineFolders(changes: { lineId: string; folderIds: string[] }[]) {
    const previous = data!.lines
    setData((d) => d && {
      ...d,
      lines: d.lines.map((l) => {
        const c = changes.find((x) => x.lineId === l.id)
        return c ? { ...l, folderIds: c.folderIds } : l
      }),
    })
    const results = await Promise.all(
      changes.map((c) =>
        fetch(`/api/drive-folders/lines/${c.lineId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ folderIds: c.folderIds }),
        }).then((r) => r.ok, () => false),
      ),
    )
    if (results.every(Boolean)) {
      showToast(changes.length > 1 ? `Saved for ${changes.length} lines` : "Saved")
    } else {
      setData((d) => d && { ...d, lines: previous })
      showToast("Couldn't save every change. Refreshing to show what's actually set.", "error")
    }
    // Folder line counts and forward notes depend on the new state.
    reload()
  }

  return (
    <div className="space-y-8 max-w-6xl">
      <div className="text-sm text-gray-600 space-y-1.5">
        <p>
          Every fax a line <strong>receives</strong> is saved as a PDF into each Google Drive folder ticked for that
          line. A folder can be picked up by another system, for example a CareTend fax queue. Lines with no folder
          ticked aren&apos;t saved to Drive; their faxes are still in Received Faxes.
        </p>
        <p className="text-xs text-gray-500">Sent faxes are never saved to Drive. Changes apply to faxes received from then on.</p>
      </div>

      {!data.configured && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          The portal Google Drive account isn&apos;t connected, so no faxes are being saved to Drive. Set
          PORTAL_GOOGLE_CLIENT_ID, PORTAL_GOOGLE_CLIENT_SECRET and PORTAL_GOOGLE_REFRESH_TOKEN on the server.
        </div>
      )}
      {data.driveError && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Couldn&apos;t reach Google Drive to check the folders ({data.driveError}). Saving still works.
        </div>
      )}

      <FolderList folders={data.folders} canAdd={data.configured} onChanged={reload} />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-base font-semibold text-gray-900">Lines</h2>
          <span className="text-sm text-gray-600">
            <strong>{savedCount}</strong> of {data.lines.length} save faxes to Drive
          </span>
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

        {data.folders.length === 0 ? (
          <p className="text-sm text-gray-500">Add a folder above, then tick which lines save into it.</p>
        ) : (
          groups.map(([company, lines]) => (
            <CompanyGroup
              key={company}
              company={company}
              lines={lines}
              folders={data.folders}
              personalDrives={data.personalDrives}
              onChange={setLineFolders}
            />
          ))
        )}
        {data.folders.length > 0 && groups.length === 0 && <p className="text-sm text-gray-500">No lines match.</p>}
      </section>
    </div>
  )
}

// ── Folders ──────────────────────────────────────────────────────────────────

function FolderList({ folders, canAdd, onChanged }: { folders: Folder[]; canAdd: boolean; onChanged: () => void }) {
  const [adding, setAdding] = useState(false)

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 className="text-base font-semibold text-gray-900">Drive folders</h2>
        {canAdd && !adding && (
          <button onClick={() => setAdding(true)} className="ml-auto px-3 py-1.5 bg-blue-600 text-white text-xs font-medium rounded-lg hover:bg-blue-700">
            Add a folder
          </button>
        )}
      </div>
      {adding && (
        <AddFolderForm
          onCancel={() => setAdding(false)}
          onAdded={() => {
            setAdding(false)
            onChanged()
          }}
        />
      )}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500 bg-gray-50">
              <th className="px-4 py-2 font-medium">Folder</th>
              <th className="px-4 py-2 font-medium">What it&apos;s for</th>
              <th className="px-4 py-2 font-medium">Shared with</th>
              <th className="px-4 py-2 font-medium">Lines</th>
              <th className="px-4 py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {folders.map((f) => (
              <FolderRow key={f.id} folder={f} onChanged={onChanged} />
            ))}
            {folders.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-4 text-gray-500">No folders yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function FolderRow({ folder, onChanged }: { folder: Folder; onChanged: () => void }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(folder.name)
  const [purpose, setPurpose] = useState(folder.purpose ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError("")
    const res = await fetch(`/api/drive-folders/${folder.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, purpose }),
    })
    setBusy(false)
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Couldn't save")
      return
    }
    setEditing(false)
    onChanged()
  }

  async function remove() {
    const msg = folder.lineCount
      ? `Remove "${folder.name}"? ${folder.lineCount} line(s) will stop saving faxes to it. The folder and its files stay in Google Drive.`
      : `Remove "${folder.name}" from this list? The folder and its files stay in Google Drive.`
    if (!confirm(msg)) return
    const res = await fetch(`/api/drive-folders/${folder.id}`, { method: "DELETE" })
    if (!res.ok) return showToast("Couldn't remove the folder", "error")
    showToast("Folder removed")
    onChanged()
  }

  if (editing)
    return (
      <tr className="border-t border-gray-100 bg-blue-50/40">
        <td colSpan={5} className="px-4 py-3">
          <form onSubmit={save} className="flex flex-wrap items-center gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className="w-64 px-3 py-1.5 border border-gray-300 rounded-lg text-sm" />
            <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="What it's for" className="flex-1 min-w-[16rem] px-3 py-1.5 border border-gray-300 rounded-lg text-sm" />
            <button disabled={busy || !name.trim()} className="px-3 py-1.5 bg-blue-600 text-white text-xs font-medium rounded-lg disabled:opacity-50">
              {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="px-2 py-1.5 text-xs text-gray-600">Cancel</button>
            {error && <p className="w-full text-xs text-red-600">{error}</p>}
          </form>
        </td>
      </tr>
    )

  return (
    <tr className="border-t border-gray-100 align-top">
      <td className="px-4 py-3">
        <a href={folder.link} target="_blank" rel="noreferrer" className="font-medium text-blue-700 hover:underline">
          {folder.name}
        </a>
        {folder.driveName && folder.driveName !== folder.name && (
          <div className="text-xs text-gray-500">In Drive: {folder.driveName}</div>
        )}
        {folder.writable === false && (
          <div className="text-xs text-red-600">Faxes can&apos;t be saved here: the folder was deleted or isn&apos;t writable.</div>
        )}
      </td>
      <td className="px-4 py-3 text-gray-700">{folder.purpose || <span className="text-gray-400">—</span>}</td>
      <td className="px-4 py-3 text-gray-700">{folder.sharedWith || <span className="text-gray-400">—</span>}</td>
      <td className="px-4 py-3 text-gray-700">{folder.lineCount}</td>
      <td className="px-4 py-3 text-right whitespace-nowrap">
        <button onClick={() => setEditing(true)} className="text-xs text-blue-600 hover:underline mr-3">Rename</button>
        <button onClick={remove} className="text-xs text-red-600 hover:underline">Remove</button>
      </td>
    </tr>
  )
}

function AddFolderForm({ onCancel, onAdded }: { onCancel: () => void; onAdded: () => void }) {
  const [mode, setMode] = useState<"create" | "existing">("create")
  const [name, setName] = useState("")
  const [purpose, setPurpose] = useState("")
  const [shareWith, setShareWith] = useState("")
  const [link, setLink] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError("")
    const res = await fetch("/api/drive-folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, purpose, mode, shareWith, link }),
    })
    setBusy(false)
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Couldn't add the folder")
      return
    }
    showToast(mode === "create" ? "Folder created in Google Drive" : "Folder added")
    onAdded()
  }

  const input = "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
  return (
    <form onSubmit={submit} className="bg-white border border-blue-200 rounded-xl p-4 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-gray-700">
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. CareTend Texas fax queue" className={`mt-1 ${input}`} />
        </label>
        <label className="text-xs font-medium text-gray-700">
          What it&apos;s for <span className="font-normal text-gray-400">(optional)</span>
          <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Picked up into CareTend for the Houston pharmacy" className={`mt-1 ${input}`} />
        </label>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="inline-flex items-center gap-2">
          <input type="radio" checked={mode === "create"} onChange={() => setMode("create")} />
          Create a new folder in Google Drive
        </label>
        <label className="inline-flex items-center gap-2">
          <input type="radio" checked={mode === "existing"} onChange={() => setMode("existing")} />
          Use a folder this system already created
        </label>
      </div>
      {mode === "create" ? (
        <label className="block text-xs font-medium text-gray-700">
          Share with <span className="font-normal text-gray-400">(the Google account that picks the faxes up, optional)</span>
          <input type="email" value={shareWith} onChange={(e) => setShareWith(e.target.value)} placeholder="e.g. faxes@primeinfusions.com" className={`mt-1 ${input}`} />
        </label>
      ) : (
        <label className="block text-xs font-medium text-gray-700">
          Google Drive folder link
          <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" className={`mt-1 ${input}`} />
          <span className="block mt-1 font-normal text-gray-500">
            Only works for folders this fax system created. For any other folder, create a new one and share it instead.
          </span>
        </label>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy || !name.trim() || (mode === "existing" && !link.trim())} className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50">
          {busy ? "Adding…" : mode === "create" ? "Create folder" : "Add folder"}
        </button>
        <button type="button" onClick={onCancel} className="px-3 py-2 text-sm text-gray-600 hover:text-gray-900">Cancel</button>
      </div>
    </form>
  )
}

// ── Lines ────────────────────────────────────────────────────────────────────

function CompanyGroup({
  company,
  lines,
  folders,
  personalDrives,
  onChange,
}: {
  company: string
  lines: Line[]
  folders: Folder[]
  personalDrives: number
  onChange: (changes: { lineId: string; folderIds: string[] }[]) => void
}) {
  function toggleAll(folderId: string, on: boolean) {
    const changes = lines
      .filter((l) => l.folderIds.includes(folderId) !== on)
      .map((l) => ({ lineId: l.id, folderIds: on ? [...l.folderIds, folderId] : l.folderIds.filter((f) => f !== folderId) }))
    if (changes.length) onChange(changes)
  }

  return (
    <section className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-gray-50 border-b border-gray-200">
            <th className="px-4 py-2.5 text-left">
              <span className="text-sm font-semibold text-gray-900">{company}</span>
              <span className="ml-2 text-xs font-normal text-gray-500">{lines.length} line{lines.length === 1 ? "" : "s"}</span>
            </th>
            <th className="px-4 py-2.5 text-left text-xs font-medium text-gray-500 w-36">Faxes received</th>
            {folders.map((f) => {
              const n = lines.filter((l) => l.folderIds.includes(f.id)).length
              return (
                <th key={f.id} className="px-3 py-2.5 text-center text-xs font-medium text-gray-700 w-40">
                  <div className="leading-tight mb-1">{f.name}</div>
                  {lines.length > 1 && (
                    <label className="inline-flex items-center gap-1 font-normal text-gray-500" title={`Tick or untick "${f.name}" for every ${company} line`}>
                      <TriCheckbox checked={n === lines.length} indeterminate={n > 0 && n < lines.length} onChange={(on) => toggleAll(f.id, on)} />
                      all
                    </label>
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-t border-gray-100 align-top">
              <td className="px-4 py-3">
                <div className="font-mono text-gray-900">{formatUsPhone(l.number)}</div>
                {l.label && <div className="text-xs text-gray-500">{l.label}</div>}
                <LineNotes line={l} folders={folders} personalDrives={personalDrives} />
              </td>
              <td className="px-4 py-3 text-gray-700">
                {l.received.toLocaleString()}
                {l.lastReceived && <div className="text-xs text-gray-500">last {shortDate(l.lastReceived)}</div>}
              </td>
              {folders.map((f) => {
                const on = l.folderIds.includes(f.id)
                return (
                  <td key={f.id} className="px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Save ${l.number} faxes to ${f.name}`}
                      checked={on}
                      onChange={() => onChange([{ lineId: l.id, folderIds: on ? l.folderIds.filter((x) => x !== f.id) : [...l.folderIds, f.id] }])}
                      className="w-4 h-4 accent-blue-600 cursor-pointer"
                    />
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function LineNotes({ line, folders, personalDrives }: { line: Line; folders: Folder[]; personalDrives: number }) {
  const via = line.forwardsTo
    ? line.forwardsTo.folderIds.map((id) => folders.find((f) => f.id === id)?.name).filter(Boolean)
    : []
  return (
    <>
      {line.forwardsTo && (
        <p className="mt-1 text-xs text-amber-700">
          Auto-forwards to {formatUsPhone(line.forwardsTo.number)}
          {via.length ? <>, so its faxes also land in: {via.join(", ")}</> : null}
        </p>
      )}
      {line.legacyFolder && (
        <p className="mt-1 text-xs text-gray-500">
          Old setting not in use: &ldquo;{line.legacyFolder.length > 48 ? line.legacyFolder.slice(0, 48) + "…" : line.legacyFolder}&rdquo;
          {personalDrives === 0 ? " (only applies to users who connect their own Google Drive; none have)" : ""}
        </p>
      )}
    </>
  )
}

function TriCheckbox({ checked, indeterminate, onChange }: { checked: boolean; indeterminate: boolean; onChange: (on: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={() => onChange(!checked)}
      className="w-3.5 h-3.5 accent-blue-600 cursor-pointer"
    />
  )
}
