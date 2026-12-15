const MEDPLUM_BASE = process.env.MEDPLUM_BASE_URL ?? 'https://api.medplum.com'

/**
 * Validates an EHR caller's Medplum bearer token AND that it belongs to our
 * Medplum project (tenant). A 200 from /auth/me alone only proves the token is
 * valid for *some* Medplum project, so the project id in the response must
 * equal MEDPLUM_PROJECT_ID.
 *
 * Fails closed: returns false when MEDPLUM_PROJECT_ID is unset, on any network
 * or parse error, and when the response carries no project id.
 */
export async function validateMedplumToken(authHeader: string): Promise<boolean> {
  const expectedProjectId = process.env.MEDPLUM_PROJECT_ID?.trim()
  if (!expectedProjectId) {
    console.error('Medplum auth rejected: MEDPLUM_PROJECT_ID is not configured')
    return false
  }

  const token = authHeader.replace(/^Bearer\s+/i, '').trim()
  if (!token) return false
  try {
    const res = await fetch(`${MEDPLUM_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    })
    if (!res.ok) return false

    // Medplum's /auth/me returns { user, project: { resourceType: 'Project', id, ... }, membership, profile, ... }
    const body = (await res.json()) as { project?: { id?: unknown } } | null
    const projectId = body?.project?.id
    return typeof projectId === 'string' && projectId === expectedProjectId
  } catch {
    return false
  }
}
