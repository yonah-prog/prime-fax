"use client"

import { useRouter, usePathname, useSearchParams } from "next/navigation"
import { useCallback, useState, useTransition } from "react"
import { showToast } from "@/components/toast"

function IcoCalendar() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="2" y="4" width="16" height="14" rx="2" />
      <path d="M2 8h16M7 2v4M13 2v4" strokeLinecap="round" />
    </svg>
  )
}

function IcoHideFailed() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="10" cy="10" r="7.5" />
      <path d="M7.5 7.5l5 5M12.5 7.5l-5 5" strokeLinecap="round" />
    </svg>
  )
}

function IcoUnread() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="2" y="5" width="16" height="12" rx="2" />
      <path d="M2 7l8 5 8-5" strokeLinecap="round" />
    </svg>
  )
}

function IcoImage() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="2" y="3" width="16" height="14" rx="2" />
      <circle cx="7.5" cy="8" r="1.5" />
      <path d="M2 14l4-4 3 3 2-2 5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IcoDownload() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M10 3v10M6.5 9.5l3.5 3.5 3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 16h14" strokeLinecap="round" />
    </svg>
  )
}

function IcoTrash() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M3.5 6h13M8 6V4h4v2M5 6l.9 10a1 1 0 001 .95h6.2a1 1 0 001-.95L15 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IcoRestore() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M4 10a6 6 0 106-6H7" strokeLinecap="round" />
      <path d="M4 6v4h4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Btn({
  icon, label, count, active, danger, onClick,
}: {
  icon: React.ReactNode
  label: string
  count?: number
  active?: boolean
  danger?: boolean
  onClick?: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-lg transition-colors min-w-[68px]
        ${active ? "bg-blue-50 text-blue-600 hover:bg-blue-100" : danger ? "text-red-500 hover:bg-red-50 hover:text-red-600" : "text-gray-600 hover:bg-gray-100 hover:text-gray-800"}`}
    >
      <div className="relative">
        {icon}
        {typeof count === "number" && count > 0 && (
          <span className="absolute -top-1.5 -right-2 bg-blue-500 text-white text-[10px] font-bold rounded-full min-w-[17px] h-[17px] flex items-center justify-center px-0.5 leading-none">
            {count > 9999 ? "9k+" : count}
          </span>
        )}
      </div>
      <span className="text-[11px] font-medium whitespace-nowrap">{label}</span>
    </button>
  )
}

const SORT_OPTIONS = [
  { value: "date_desc", label: "Fax Date (newest)" },
  { value: "date_asc", label: "Fax Date (oldest)" },
  { value: "status", label: "Status" },
  { value: "pages", label: "Pages" },
  { value: "to_number", label: "To Number" },
  { value: "subject", label: "Subject" },
  { value: "from_number", label: "From Number" },
]

interface Props {
  failedCount?: number
  unreadCount?: number
  total?: number
  totalFaxPages?: number
  isTrash?: boolean
  showDeletedToggle?: boolean
  phoneNumbers?: { number: string; label: string | null }[]
  users?: { id: string; name: string; email?: string }[]
  /** Optional company filter (URL param `companyId`); omitted = no dropdown. */
  companies?: { id: string; name: string }[]
  /** IDs of the faxes currently listed — used by "Download All". */
  faxIds?: string[]
  /** The user's assigned main-line number; the number view defaults to it. */
  defaultNumber?: string | null
}

export default function FaxToolbar({
  failedCount = 0,
  unreadCount = 0,
  total = 0,
  totalFaxPages = 0,
  isTrash = false,
  showDeletedToggle = false,
  phoneNumbers = [],
  users = [],
  companies = [],
  faxIds = [],
  defaultNumber = null,
}: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [, startTransition] = useTransition()
  const [downloading, setDownloading] = useState(false)
  const [acting, setActing] = useState(false)

  async function bulkAll(action: "trash" | "delete" | "restore") {
    if (acting) return
    const n = faxIds.length
    if (n === 0) { showToast("No faxes to update", "error"); return }
    const verb = action === "delete" ? "permanently delete" : action === "trash" ? "move to trash" : "restore"
    const warn = action === "delete" ? " This cannot be undone." : ""
    if (!confirm(`Are you sure you want to ${verb} all ${n} fax${n === 1 ? "" : "es"}?${warn}`)) return
    setActing(true)
    try {
      const res = await fetch("/api/faxes/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: faxIds, action }),
      })
      if (!res.ok) {
        const msg = await res.json().catch(() => null)
        showToast(msg?.error ?? "Action failed", "error")
        return
      }
      const data = await res.json().catch(() => ({}))
      const affected = data?.affected ?? n
      showToast(`${affected} fax${affected === 1 ? "" : "es"} ${action === "trash" ? "moved to trash" : action === "restore" ? "restored" : "deleted"}`)
      startTransition(() => router.refresh())
    } finally {
      setActing(false)
    }
  }

  async function downloadAll() {
    if (downloading) return
    if (faxIds.length === 0) { showToast("No faxes to download", "error"); return }
    setDownloading(true)
    try {
      const res = await fetch("/api/faxes/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: faxIds }),
      })
      if (!res.ok) {
        const msg = await res.json().catch(() => null)
        showToast(msg?.error ?? "Download failed", "error")
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `faxes-${new Date().toISOString().slice(0, 10)}.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      showToast("Download started")
    } finally {
      setDownloading(false)
    }
  }

  const hideFailed = searchParams.get("hideFailed") === "1"
  const unreadOnly = searchParams.get("unread") === "1"
  const showDateRange = searchParams.get("dateRange") === "1"
  // With no explicit number param, default the dropdown to the user's main line
  // (when it's one of the pickable numbers); otherwise show all accessible numbers.
  const hasDefault = !!defaultNumber && phoneNumbers.some((pn) => pn.number === defaultNumber)
  // A user/company filter suspends that default (the page does the same), so the
  // dropdown reads "All Numbers" unless a number was explicitly picked.
  const selectedUserId = searchParams.get("userId") ?? ""
  const selectedCompanyId = searchParams.get("companyId") ?? ""
  const narrowed = !!selectedUserId || !!selectedCompanyId
  const selectedNumber = searchParams.get("number") ?? (hasDefault && !narrowed ? (defaultNumber as string) : "all")
  const imageView = searchParams.get("imageView") === "1"
  const sortBy = searchParams.get("sortBy") ?? "date_desc"
  const showDeleted = searchParams.get("showDeleted") === "1"

  const update = useCallback(
    (key: string, value: string | null) => {
      const params = new URLSearchParams(searchParams.toString())
      if (value) params.set(key, value)
      else params.delete(key)
      params.delete("page")
      startTransition(() => router.push(`${pathname}?${params.toString()}`))
    },
    [router, pathname, searchParams]
  )

  function toggle(key: string, val: string) {
    update(key, searchParams.get(key) === val ? null : val)
  }

  const hasFilters =
    searchParams.get("q") ||
    searchParams.get("from") ||
    searchParams.get("to") ||
    searchParams.get("hideFailed") ||
    searchParams.get("unread") ||
    searchParams.get("number") ||
    searchParams.get("userId") ||
    searchParams.get("companyId") ||
    searchParams.get("showDeleted")

  return (
    <div className="mb-4 space-y-2">
      {/* Icon button row */}
      <div className="flex items-center gap-0.5 flex-wrap border-b border-gray-100 pb-2">
        <Btn icon={<IcoCalendar />} label="Date Range" active={showDateRange} onClick={() => toggle("dateRange", "1")} />
        <Btn icon={<IcoHideFailed />} label="Hide Failed" count={failedCount} active={hideFailed} onClick={() => toggle("hideFailed", "1")} />
        <Btn icon={<IcoImage />} label="Image View" active={imageView} onClick={() => toggle("imageView", "1")} />
        <Btn icon={<IcoUnread />} label="Unread Only" count={unreadCount} active={unreadOnly} onClick={() => toggle("unread", "1")} />
        <Btn icon={<IcoDownload />} label="Download All" active={downloading} onClick={downloadAll} />
        {isTrash ? (
          <>
            <Btn icon={<IcoTrash />} label="Delete All" danger active={acting} onClick={() => bulkAll("delete")} />
            <Btn icon={<IcoRestore />} label="Restore All" active={acting} onClick={() => bulkAll("restore")} />
          </>
        ) : (
          <Btn icon={<IcoTrash />} label="Trash All" danger count={total > 0 ? total : undefined} active={acting} onClick={() => bulkAll("trash")} />
        )}
      </div>

      {/* Date range inputs */}
      {showDateRange && (
        <div className="flex items-center gap-3 px-1 py-2 bg-gray-50 rounded-lg border border-gray-100">
          <label className="text-xs text-gray-500 font-medium">From</label>
          <input
            type="date"
            defaultValue={searchParams.get("from") ?? ""}
            onChange={(e) => update("from", e.target.value || null)}
            className="border border-gray-200 rounded px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <label className="text-xs text-gray-500 font-medium">To</label>
          <input
            type="date"
            defaultValue={searchParams.get("to") ?? ""}
            onChange={(e) => update("to", e.target.value || null)}
            className="border border-gray-200 rounded px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      )}

      {/* Search + filter bar */}
      <div className="flex items-center gap-2 flex-wrap">
        <input
          type="search"
          placeholder="Search number or name…"
          defaultValue={searchParams.get("q") ?? ""}
          onChange={(e) => update("q", e.target.value || null)}
          className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-52"
        />
        {phoneNumbers.length > 0 && (
          <select
            value={selectedNumber}
            onChange={(e) => update("number", e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
          >
            <option value="all">All Numbers</option>
            {phoneNumbers.map((p) => (
              <option key={p.number} value={p.number}>
                {p.number}{p.label ? ` — ${p.label}` : ""}{p.number === defaultNumber ? "  (Main line)" : ""}
              </option>
            ))}
          </select>
        )}
        {companies.length > 0 && (
          <select
            value={selectedCompanyId}
            onChange={(e) => update("companyId", e.target.value || null)}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
          >
            <option value="">All Companies</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
        {users.length > 0 && (
          <select
            value={selectedUserId}
            onChange={(e) => update("userId", e.target.value || null)}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
          >
            <option value="">All Users</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {(u.name || "Unnamed") + (u.email ? ` — ${u.email}` : "")}
              </option>
            ))}
          </select>
        )}

        {/* Sort by */}
        <select
          value={sortBy}
          onChange={(e) => update("sortBy", e.target.value === "date_desc" ? null : e.target.value)}
          className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
        >
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>

        {/* Show Deleted toggle */}
        {showDeletedToggle && (
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <div
              onClick={() => toggle("showDeleted", "1")}
              className={`relative w-9 h-5 rounded-full transition-colors ${showDeleted ? "bg-blue-600" : "bg-gray-200"}`}
            >
              <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${showDeleted ? "translate-x-4" : ""}`} />
            </div>
            <span className="text-xs text-gray-500 font-medium">Show Deleted</span>
          </label>
        )}

        <span className="text-xs text-gray-400 ml-auto">
          {total.toLocaleString()} fax{total !== 1 ? "es" : ""}
          {totalFaxPages > 0 && ` · ${totalFaxPages.toLocaleString()} page${totalFaxPages !== 1 ? "s" : ""}`}
        </span>
        {hasFilters && (
          <button onClick={() => router.push(pathname)} className="text-xs text-gray-400 hover:text-gray-700 underline">
            Clear filters
          </button>
        )}
      </div>
    </div>
  )
}
