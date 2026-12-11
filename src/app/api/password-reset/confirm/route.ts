import { NextResponse } from "next/server"
import bcrypt from "bcryptjs"
import { confirmPasswordReset } from "@/lib/password-reset"

// Public: sets the password from an emailed link.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}))
  const error = await confirmPasswordReset(
    typeof body?.token === "string" ? body.token : "",
    typeof body?.password === "string" ? body.password : "",
    (p) => bcrypt.hash(p, 12),
  )
  if (error) return NextResponse.json({ error }, { status: 400 })
  return NextResponse.json({ ok: true })
}
