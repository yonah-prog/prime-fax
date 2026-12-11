import { NextResponse } from "next/server"
import { requestPasswordReset } from "@/lib/password-reset"

// Public: the "Forgot password" form. Always answers the same way.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}))
  const email = typeof body?.email === "string" ? body.email : ""
  try {
    await requestPasswordReset(email)
  } catch (e) {
    console.error("[password-reset] request failed:", e instanceof Error ? e.message : e)
  }
  return NextResponse.json({ ok: true })
}
