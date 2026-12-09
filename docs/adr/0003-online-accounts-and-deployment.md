# Online accounts use a separate authenticated API

Approved for #46 on 2026-12-09.

The WebGPU game remains browser-side. A public Azure Storage static website serves
the Vite build over HTTPS. Normal gameplay requires email-code sign-in through
Microsoft-hosted Entra External ID pages. Public self-service sign-up uses the
existing Entra workforce tenant's B2B user flow; players are created as guest
accounts without manual invitations. Tenant administrators can see and manage
those guest identities. Static assets are public: the UI login gate is not access
control for downloaded code.

A separate Azure Functions Flex Consumption API validates delegated **access
tokens**, including signature, issuer, audience, expiry, scope and authorized SPA
client. It derives account keys from issuer and subject, never email. It does not
accept an account ID supplied by the caller. CORS allows the deployed website
origin; CORS is not authentication.

Azure Table Storage stores each account's Best, tutorial state and nickname.
Solved Levels and unlocking are derived from Best, using the existing rules.
ETag-conditional updates retry concurrent merges and never replace a better Best
with a worse one. Pending local saves are scoped to the signed-in account.
Anonymous progress and unfinished surface edits are not imported.

The signed-in-only leaderboard totals each Level's Best Stars and gives tied
totals competition ranks (1, 1, 3). Nicknames need not be unique. Neither email nor
internal account keys are exposed. Grades remain client-reported: field checks and
progression checks do **not** make this a cheat-proof competition.

Game-data deletion leaves only a pseudonymous deletion tombstone and a new
generation marker, with no nickname or achievements. This prevents old clients
from restoring deleted progress, including after explicit profile recreation.
Login-identity deletion is an administrator request, not a tenant-wide Graph write
permission granted to the game. Explain this distinction before confirmation.

## Deployment constraints

- Use the approved Azure for Students subscription, subject to eligibility.
- Prefer Switzerland North; exclusive Swiss data residency is not required.
- Use the existing workforce directory for public email-code signup; don't create
  a separate CIAM tenant or custom email/password system.
- Static Web Apps' available regions do not intersect this subscription's allowed
  regions, so use Storage static website hosting instead.
- Separate public web storage from private game data/Functions artifacts.
- Managed identity and RBAC, no database passwords or shared-key authentication.
- No always-ready instances; accept cold starts. Small audience, no availability
  SLA. Manual, repeatable deployment on Azure-provided HTTPS addresses.
- Planned ceiling CHF 20/month. Budget alerts and diagnostic caps are **not** hard
  spending caps. Student subscription expiry/credits can interrupt service.
- Resource creation requires a separate provisioning approval.

## Consequences

Local development without online environment settings retains the existing
anonymous game. Production builds without complete online settings fail closed
with a setup message. Configured development exercises the same account flow as
production.

Table Storage is suitable for the course-sized audience. The leaderboard scans
profiles and sorts totals; revisit indexing/materialized rankings before opening
the game to a much larger audience. No paid gateway, SQL server, custom email
sender, custom domain, or administrator dashboard is introduced.

The infrastructure follows the official TypeScript HTTP Flex template and Azure
Verified Modules. The Log Analytics workspace uses the ARM resource directly
because the verified module exposes an integer-only GB ingestion cap, whereas
this application needs a 0.1 GB/day cap.
