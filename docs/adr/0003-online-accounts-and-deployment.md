# Online accounts and Azure deployment

Status: Accepted for issue #46 on 2026-12-09; implementation prepared, deployment
not approved.

## Decision

The WebGPU game remains browser-side and is served publicly over HTTPS from an
Azure Storage static website. Normal production gameplay requires an
app-managed email-code sign-in. An Azure Functions Flex Consumption API validates
codes, manages opaque sessions, and protects player profiles and the leaderboard.
Private Azure Table Storage holds game and authentication data.

Azure Communication Services (ACS) Email with an Azure-managed sender domain is
the temporary email provider for this MVP. The API uses a user-assigned managed
identity and narrowly scoped RBAC; no storage key, email password, or
database-password configuration is used.

An email address is normalized and represented in storage by an HMAC-derived
key. Codes are cryptographically random, expire after 10 minutes, are single-use,
and allow at most five guesses. Requests use a per-address cooldown and a
subscription-wide rolling hourly limit matching the Azure-managed-domain quota.
The response for any valid address is generic to avoid revealing whether an
account exists. Only code hashes are stored. Sessions are random 256-bit bearer
tokens, stored as hashes, and expire after 30 days or on sign-out.

Profiles store nickname, tutorial state and per-Level Best results. Board
unlocking is derived from Best. Pending local saves are scoped to the signed-in
account and merge monotonically. The signed-in-only leaderboard totals Best
Stars and uses competition ranks (1, 1, 3). Grades remain client-reported, so
this is a casual ranking, not a cheat-proof competition.

Account deletion removes the login identity, sessions, challenges and game data.
A cleared pseudonymous progress tombstone remains so stale clients cannot
restore deleted results. The browser also clears the account's local progress
cache and saved session. The bearer session is stored in `localStorage`; a
Content Security Policy restricts executable scripts and third-party connections
to reduce, but not eliminate, the impact of a browser XSS flaw.

## Constraints and approval boundary

- Use the user's Azure for Students subscription, subject to eligibility,
  policy and quota. Prefer Switzerland North; Swiss-only data residency is not
  required.
- Static Web Apps' available regions do not intersect the subscription's allowed
  locations; use Storage static website hosting.
- Use separate public web hosting and private data/Function storage.
- Flex Consumption has no always-ready instances; accept cold starts and no
  availability SLA. The expected audience is small.
- Target a CHF 20/month alert budget. Alerts and diagnostic caps are not hard
  spending limits.
- ACS Email's managed domain is capped at 10 emails/hour per subscription (and
  5 per minute), cannot have that quota increased, and Microsoft plans to retire
  ACS Email on 2028-09-30. Migrate before retirement.
- Implementation and local Bicep preparation do not authorize Azure writes.
  Registering `Microsoft.Communication`, creating resources, and deployment each
  require separate explicit approval.

## Consequences

Local development without `VITE_API_URL` keeps the anonymous game; production
builds without online API configuration fail closed behind the sign-in gate.
Email-code integration tests use an in-memory auth store and a fake email sender;
real email delivery and Azure behavior still require approved provisioning.

The Azure-managed sender is suitable only for a small course audience. If expected
signup peaks exceed the provider's limit, or if the retirement deadline cannot be
met, choose a replacement email provider before launching. The leaderboard scans
course-sized profile data and should be revisited before a much larger audience.

The static website's CSP must be updated if the API host changes. Browser-held
bearer tokens remain accessible to same-origin JavaScript, so CSP is defense in
depth rather than a substitute for safe DOM handling and dependency hygiene.
