"use client"

import { useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

export default function ResetPasswordForm() {
  const token = useSearchParams().get("token") ?? ""
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    if (password.length < 8) return setError("Password must be at least 8 characters.")
    if (password !== confirm) return setError("The two passwords don't match.")
    setLoading(true)
    const res = await fetch("/api/password-reset/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    })
    setLoading(false)
    if (res.ok) return setDone(true)
    const data = await res.json().catch(() => ({}))
    setError(data.error ?? "Something went wrong. Try again.")
  }

  const input = "w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:border-[#5469d4] focus:ring-2 focus:ring-[#5469d4]/30"

  return (
    <div className="min-h-screen flex items-center justify-center bg-white px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/premier-health-logo.svg" alt="Premier Health" className="h-9 w-auto" />
        </div>
        <h1 className="text-2xl font-bold text-gray-900">Set a new password</h1>
        {done ? (
          <>
            <p className="text-sm text-gray-600 mt-3">Your password is set. You can sign in now.</p>
            <Link href="/login" className="mt-6 inline-block w-full text-center py-2.5 rounded-lg bg-[#5469d4] hover:bg-[#3a4bc4] text-white text-sm font-semibold">Sign in</Link>
          </>
        ) : !token ? (
          <p className="text-sm text-gray-600 mt-3">This link is incomplete. <Link href="/forgot-password" className="text-[#5469d4] hover:underline">Ask for a new one</Link>.</p>
        ) : (
          <form onSubmit={submit} className="space-y-4 mt-6">
            {error && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">{error}</div>}
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" placeholder="New password (8+ characters)" className={input} />
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" placeholder="Type it again" className={input} />
            <button type="submit" disabled={loading}
              className="w-full py-2.5 rounded-lg bg-[#5469d4] hover:bg-[#3a4bc4] text-white text-sm font-semibold disabled:opacity-60">
              {loading ? "Saving…" : "Set password"}
            </button>
          </form>
        )}
        <p className="text-sm mt-6"><Link href="/forgot-password" className="text-[#5469d4] hover:underline">Need a new link?</Link></p>
      </div>
    </div>
  )
}
