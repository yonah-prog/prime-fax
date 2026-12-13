import { createPublicKey, verify } from "crypto"

/** DER prefix of an Ed25519 SubjectPublicKeyInfo; the 32-byte raw key follows it. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex")

/** Reject webhooks whose timestamp is more than this far from now (replay window). */
export const TELNYX_TIMESTAMP_TOLERANCE_SECONDS = 300

/**
 * Pure Ed25519 check of a Telnyx webhook signature.
 *
 * Telnyx signs `${timestamp}|${rawBody}` and sends the signature base64-encoded
 * in `telnyx-signature-ed25519`, with the unix-seconds timestamp in
 * `telnyx-timestamp`. The public key from the Telnyx portal is the base64 of the
 * raw 32-byte Ed25519 key.
 *
 * Returns false (never throws) on a malformed key, signature or timestamp, a
 * signature mismatch, or a timestamp outside the tolerance window.
 */
export function verifyTelnyxSignature(
  publicKeyBase64: string,
  rawBody: string,
  signature: string,
  timestamp: string,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): boolean {
  try {
    if (!/^\d+$/.test(timestamp)) return false
    const ts = Number(timestamp)
    if (!Number.isSafeInteger(ts)) return false
    if (Math.abs(nowSeconds - ts) > TELNYX_TIMESTAMP_TOLERANCE_SECONDS) return false

    const rawKey = Buffer.from(publicKeyBase64.trim(), "base64")
    if (rawKey.length !== 32) return false
    const sig = Buffer.from(signature.trim(), "base64")
    if (sig.length !== 64) return false

    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, rawKey]),
      format: "der",
      type: "spki",
    })
    // Ed25519 takes no digest algorithm, hence null.
    return verify(null, Buffer.from(`${timestamp}|${rawBody}`, "utf8"), key, sig)
  } catch {
    return false
  }
}

/**
 * Verifies a Telnyx webhook against TELNYX_WEBHOOK_PUBLIC_KEY.
 * Fails closed: an unset key, or a missing signature/timestamp header, is a rejection.
 */
export function verifyTelnyxWebhook(
  rawBody: string,
  signature: string | null,
  timestamp: string | null
): boolean {
  const publicKey = process.env.TELNYX_WEBHOOK_PUBLIC_KEY
  if (!publicKey) {
    console.error("Telnyx webhook rejected: TELNYX_WEBHOOK_PUBLIC_KEY is not configured")
    return false
  }
  if (!signature || !timestamp) return false
  return verifyTelnyxSignature(publicKey, rawBody, signature, timestamp)
}
