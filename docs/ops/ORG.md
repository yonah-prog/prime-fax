# prime-fax operating model

## Org
Yonah (owner)
└── COO (prime-fax only: this repo and platform)
    ├── Director of Engineering — code health, build, schema/migrations, tests  (`.claude/agents/director-engineering.md`)
    ├── Director of Security & Compliance — HIPAA/PHI, auth, access, webhooks, audit  (`.claude/agents/director-security-compliance.md`)
    ├── Director of Platform & Reliability — Railway, cron, Telnyx/HumbleFax/Drive/S3/email/EHR  (`.claude/agents/director-platform-reliability.md`)
    └── Director of Product & UX — user flows, copy/branding, half-built features, roadmap  (`.claude/agents/director-product-ux.md`)

Anything outside this repo is out of scope and goes back to Yonah.

## How work is tracked: one ledger
`docs/ops/LEDGER.md` is the single source of truth for work coming in and going out.
- Every request that arrives (from the owner, the Chief of Staff, another session) gets a row **before** work starts.
- Every hand-off, report sent, PR opened or decision needed updates that row.
- Nothing is "in flight" unless it is in the ledger.

## Message rules (everyone, including the COO)
Status reports go to Yonah directly in the COO session, in this same shape. (The Chief of Staff role was shut down on 2026-12-12; do not message its sessions.) Approvals must be typed by Yonah in the COO session.

1. **5 lines max** in chat. Long detail goes in a file under `docs/ops/reports/` and the message links it.
2. Every message uses this shape:
   ```
   STATUS: one line
   DONE: ledger IDs closed
   IN PROGRESS: ledger IDs
   NEEDS YOU: items for Yonah only, each with the COO's recommendation, or "none"
   ```
3. Refer to work by ledger ID (e.g. `PF-007`), not by re-describing it.
4. One decision per message. If there are more, they wait in the ledger with status `needs-owner`.

## Statuses
`new` → `assigned` → `in-progress` → `review` → `done`; side states `needs-owner`, `blocked`, `dropped`.
