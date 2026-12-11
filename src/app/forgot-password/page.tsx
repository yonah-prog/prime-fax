"use client"

import { useState } from "react"
import Link from "next/link"

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("")
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    await fetch("/api/password-reset/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }).catch(() => {})
    setLoading(false)
    setSent(true)
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-white px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/premier-health-logo.svg" alt="Premier Health" className="h-9 w-auto" />
        </div>
        <h1 className="text-2xl font-bold text-gray-900">Forgot your password?</h1>
        {sent ? (
          <p className="text-sm text-gray-600 mt-3 leading-relaxed">
            If <span className="font-medium">{email}</span> has a fax portal account, a link to set a new password is on its way.
            It works once and expires in 24 hours. Check your spam folder if it doesn&apos;t arrive in a few minutes.
          </p>
        ) : (
          <>
            <p className="text-sm text-gray-500 mt-1.5 mb-6">Enter your email and we&apos;ll send you a link to set a new password.</p>
            <form onSubmit={submit} className="space-y-4">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="you@company.com"
                className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#5469d4] focus:ring-2 focus:ring-[#5469d4]/30"
              />
              <button type="submit" disabled={loading}
                className="w-full py-2.5 rounded-lg bg-[#5469d4] hover:bg-[#3a4bc4] text-white text-sm font-semibold disabled:opacity-60">
                {loading ? "Sending…" : "Send reset link"}
              </button>
            </form>
          </>
        )}
        <p className="text-sm mt-6"><Link href="/login" className="text-[#5469d4] hover:underline">← Back to sign in</Link></p>
      </div>
    </div>
  )
}
