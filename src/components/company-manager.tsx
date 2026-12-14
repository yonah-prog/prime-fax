"use client"

import { useEffect, useRef, useState } from "react"
import {
  FAX_FILE_NAME_TEMPLATE_MAX,
  FAX_FILE_NAME_TOKENS,
  renderFaxFileName,
  sampleFaxFileNameContext,
  validateFaxFileNameTemplate,
} from "@/lib/fax-file-name"

interface CompanyRow {
  id: string
  name: string
  logoUrl: string | null
  contactInfo: string | null
  driveFileNameTemplate: string | null
  lineCount: number
}

const ACCEPT = ".png,.jpg,.jpeg,.svg,.webp"

export default function CompanyManager() {
  const [companies, setCompanies] = useState<CompanyRow[]>([])
  const [loading, setLoading] = useState(true)
  const [newName, setNewName] = useState("")
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState("")

  async function fetchCompanies(): Promise<CompanyRow[]> {
    const res = await fetch("/api/companies")
    return res.ok ? res.json() : []
  }

  async function load() {
    setCompanies(await fetchCompanies())
  }

  useEffect(() => {
    fetchCompanies().then((rows) => { setCompanies(rows); setLoading(false) })
  }, [])

  async function addCompany(e: React.FormEvent) {
    e.preventDefault()
    if (!newName.trim()) return
    setAdding(true)
    setAddError("")
    const res = await fetch("/api/companies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName }),
    })
    setAdding(false)
    if (!res.ok) {
      setAddError((await res.json().catch(() => ({}))).error ?? "Couldn't add the company")
      return
    }
    setNewName("")
    await load()
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <p className="text-sm text-gray-600">
        Every fax line belongs to a company. Its cover sheet uses the company&apos;s logo, converted to black and white
        so it prints clearly on any fax machine. A company with no logo gets its name in large type instead. Link lines
        to a company on <a href="/numbers" className="text-blue-600 hover:underline">Numbers &amp; Caller ID</a>.
      </p>

      <form onSubmit={addCompany} className="flex items-start gap-2">
        <div>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New company name"
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm w-72 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {addError && <p className="text-xs text-red-600 mt-1">{addError}</p>}
        </div>
        <button
          type="submit"
          disabled={adding || !newName.trim()}
          className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50"
        >
          {adding ? "Adding..." : "Add company"}
        </button>
      </form>

      {loading ? (
        <p className="text-sm text-gray-400">Loading...</p>
      ) : companies.length === 0 ? (
        <p className="text-sm text-gray-500">No companies yet.</p>
      ) : (
        <div className="space-y-3">
          {companies.map((c) => <CompanyCard key={c.id} company={c} onChange={load} />)}
        </div>
      )}
    </div>
  )
}

function CompanyCard({ company, onChange }: { company: CompanyRow; onChange: () => Promise<void> }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(company.name)
  const [contactInfo, setContactInfo] = useState(company.contactInfo ?? "")

  async function uploadLogo(file: File) {
    setBusy(true)
    setError("")
    const fd = new FormData()
    fd.append("file", file)
    const res = await fetch(`/api/companies/${company.id}/logo`, { method: "POST", body: fd })
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "Upload failed")
    await onChange()
    setBusy(false)
  }

  async function removeLogo() {
    if (!confirm(`Remove ${company.name}'s logo? Its cover sheet will show the company name instead.`)) return
    setBusy(true)
    await fetch(`/api/companies/${company.id}/logo`, { method: "DELETE" })
    await onChange()
    setBusy(false)
  }

  async function save() {
    setBusy(true)
    setError("")
    const res = await fetch(`/api/companies/${company.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, contactInfo }),
    })
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "Couldn't save")
    else setEditing(false)
    await onChange()
    setBusy(false)
  }

  async function remove() {
    const lines = company.lineCount === 1 ? "1 line" : `${company.lineCount} lines`
    if (!confirm(`Delete ${company.name}? ${lines} will be unlinked and use a plain text letterhead.`)) return
    await fetch(`/api/companies/${company.id}`, { method: "DELETE" })
    await onChange()
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 flex gap-6 items-start">
      {/* Letterhead as it will appear on the cover sheet */}
      <div className="w-72 h-24 shrink-0 border border-gray-200 rounded-lg bg-white flex items-center px-4">
        {company.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={company.logoUrl} alt={`${company.name} logo`} className="max-h-16 max-w-full object-contain" />
        ) : (
          <span className="font-bold text-lg tracking-tight text-black uppercase leading-tight">{company.name}</span>
        )}
      </div>

      <div className="flex-1 min-w-0">
        {editing ? (
          <div className="space-y-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm w-full focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <textarea
              value={contactInfo}
              onChange={(e) => setContactInfo(e.target.value)}
              rows={3}
              placeholder={"Optional lines under the logo, e.g.\n123 Main St, Brooklyn NY 11201\nPhone (718) 555-0100"}
              className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm w-full focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex gap-3">
              <button onClick={save} disabled={busy} className="text-sm text-blue-600 hover:underline">Save</button>
              <button onClick={() => { setEditing(false); setName(company.name); setContactInfo(company.contactInfo ?? "") }} className="text-sm text-gray-500 hover:underline">Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <h2 className="text-base font-semibold text-gray-900">{company.name}</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {company.lineCount === 1 ? "1 line" : `${company.lineCount} lines`}
              {" · "}
              {company.logoUrl ? "Logo on file" : "No logo: name shown as text"}
            </p>
            {company.contactInfo && <p className="text-xs text-gray-600 mt-1 whitespace-pre-line">{company.contactInfo}</p>}
          </>
        )}

        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}

        {!editing && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3 text-sm">
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadLogo(f); e.target.value = "" }}
            />
            <button onClick={() => fileRef.current?.click()} disabled={busy} className="text-blue-600 hover:underline disabled:opacity-50">
              {busy ? "Working..." : company.logoUrl ? "Replace logo" : "Upload logo"}
            </button>
            {company.logoUrl && (
              <button onClick={removeLogo} disabled={busy} className="text-gray-600 hover:underline">Remove logo</button>
            )}
            <a href={`/api/companies/${company.id}/preview`} target="_blank" rel="noreferrer" className="text-gray-600 hover:underline">
              Preview cover sheet
            </a>
            <button onClick={() => setEditing(true)} className="text-gray-600 hover:underline">Edit</button>
            <button onClick={remove} className="text-red-500 hover:underline">Delete</button>
          </div>
        )}
        <p className="text-xs text-gray-400 mt-2">PNG, JPG, SVG or WebP. Use the largest version you have; a wide logo works best.</p>

        <DriveFileName company={company} onChange={onChange} />
      </div>
    </div>
  )
}

/** How the Google Drive copies of this company's received faxes are named. */
function DriveFileName({ company, onChange }: { company: CompanyRow; onChange: () => Promise<void> }) {
  const saved = company.driveFileNameTemplate ?? ""
  const inputRef = useRef<HTMLInputElement>(null)
  const [template, setTemplate] = useState(saved)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [justSaved, setJustSaved] = useState(false)

  const invalid = validateFaxFileNameTemplate(template)
  const blank = !template.trim()
  const dirty = template.trim() !== saved
  const unique = /\{\s*(id|time)\s*\}/i.test(template)

  async function put(value: string) {
    setBusy(true)
    setError("")
    setJustSaved(false)
    const res = await fetch(`/api/companies/${company.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ driveFileNameTemplate: value }),
    })
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "Couldn't save")
    else { setTemplate(value.trim()); setJustSaved(true) }
    await onChange()
    setBusy(false)
  }

  function insertToken(token: string) {
    const el = inputRef.current
    const at = el?.selectionStart ?? template.length
    const end = el?.selectionEnd ?? at
    setTemplate(template.slice(0, at) + `{${token}}` + template.slice(end))
    setJustSaved(false)
    el?.focus()
  }

  return (
    <div className="mt-4 pt-4 border-t border-gray-100">
      <h3 className="text-sm font-semibold text-gray-900">Drive file name</h3>
      <p className="text-xs text-gray-500 mt-0.5">
        How received faxes on this company&apos;s lines are named when they are copied to Google Drive. Leave blank to
        keep the default names.
      </p>

      <div className="flex items-start gap-2 mt-2">
        <input
          ref={inputRef}
          value={template}
          onChange={(e) => { setTemplate(e.target.value); setJustSaved(false) }}
          maxLength={FAX_FILE_NAME_TEMPLATE_MAX}
          placeholder="Default names, e.g. try {date}_{from10}_{id}"
          spellCheck={false}
          aria-label={`Drive file name template for ${company.name}`}
          aria-invalid={!!invalid}
          className={`px-3 py-1.5 border rounded-lg text-sm font-mono flex-1 min-w-0 focus:outline-none focus:ring-2 ${invalid ? "border-red-400 focus:ring-red-500" : "border-gray-300 focus:ring-blue-500"}`}
        />
        <button
          onClick={() => put(template)}
          disabled={busy || !dirty || !!invalid}
          className="px-3 py-1.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "Saving..." : "Save"}
        </button>
      </div>

      {invalid && <p className="text-xs text-red-600 mt-1">{invalid}</p>}
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}

      {!invalid && (
        <div className="text-xs text-gray-600 mt-2">
          {blank ? (
            <>
              <p>Example with the default names:</p>
              <p className="font-mono text-gray-900 break-all mt-0.5">
                {renderFaxFileName(null, sampleFaxFileNameContext(company.name, "portal"))}
                <span className="font-sans text-gray-500"> in Google Drive Folders</span>
              </p>
              <p className="font-mono text-gray-900 break-all">
                {renderFaxFileName(null, sampleFaxFileNameContext(company.name, "drive"))}
                <span className="font-sans text-gray-500"> in staff members&apos; own connected Drives</span>
              </p>
            </>
          ) : (
            <>
              <p>Example:</p>
              <p className="font-mono text-gray-900 break-all mt-0.5">{renderFaxFileName(template, sampleFaxFileNameContext(company.name))}</p>
              {!unique && (
                <p className="text-amber-700 mt-1">
                  Two faxes could get the same name. Add {"{id}"} or {"{time}"} to keep every file name different.
                </p>
              )}
            </>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
        {FAX_FILE_NAME_TOKENS.map((t) => (
          <button
            key={t.token}
            type="button"
            onClick={() => insertToken(t.token)}
            title={`Insert {${t.token}}`}
            className="text-xs text-left text-gray-500 hover:text-blue-600"
          >
            <span className="font-mono text-gray-900">{`{${t.token}}`}</span> {t.description}
          </button>
        ))}
      </div>
      <p className="text-xs text-gray-400 mt-2">
        Click a placeholder to insert it. Dates and times in a template are Eastern Time (New York). The name always
        ends in .pdf, and characters Windows does not allow in file names are removed.
      </p>

      <div className="flex items-center gap-4 mt-2 text-sm">
        {(saved || !blank) && (
          <button
            onClick={() => (saved ? put("") : setTemplate(""))}
            disabled={busy}
            className="text-gray-600 hover:underline disabled:opacity-50"
          >
            Reset to default
          </button>
        )}
        {justSaved && !dirty && <span className="text-xs text-green-700">Saved. New faxes will use this name.</span>}
      </div>
    </div>
  )
}
