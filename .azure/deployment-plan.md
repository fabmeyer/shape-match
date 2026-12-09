# Azure deployment plan

Status: Planning

Implementation is prepared and locally verified. Provisioning has not been
approved or performed; regional capacity and identity eligibility remain gates.

## Approved scope

Approved in the #46 design interview on 2026-12-09. Switzerland North is
preferred for regional resources; Switzerland-only data residency is not required.
Resource creation and deployment require a separate approval.

- Public HTTPS site; single-player WebGPU game, with mandatory email-code login.
- Public self-registration through an email one-time-code user flow in the
  existing Microsoft Entra workforce tenant. No manual invitations; each player
  is created as a guest account visible to that tenant's administrators.
- Cloud-saved Best, Board progression, and tutorial completion; new accounts start
  fresh. No migration of anonymous progress or unfinished surface edits.
- Account-isolated local pending saves, explicit sync errors, monotonic merges.
- Signed-in leaderboard: nicknames, total Best Stars, competition ranks.
- Casual, client-reported grades; not a cheat-proof competition.
- Self-service game-data deletion; identity deletion by administrator request.
- Small course audience, planned ceiling CHF 20/month, budget alerts rather than
  a hard spending cap. Keep running until manually shut down.

## Architecture

- Azure for Students subscription, subject to eligibility and quota checks.
- Public Azure Storage static website with default HTTPS endpoint.
- Azure Functions Flex Consumption, no always-ready instances.
- Separate private storage account for Table Storage and Functions artifacts.
- Managed identity and data-plane RBAC; no database passwords.
- Existing Entra workforce tenant, B2B self-service sign-up user flow using email
  one-time codes, SPA and delegated API registrations. No separate CIAM tenant is
  created; tenant administrators can manage player guest accounts.
- Switzerland North for regional resources.
- Manual, repeatable deployment; minimal limited diagnostics; no custom domain.

## Remaining preparation

- [x] Implement and test authenticated API, synchronization, and account UI.
- [x] Generate repeatable infrastructure and deployment instructions.
- [ ] Verify subscription eligibility, regional quotas, and cost estimate.
- [ ] Confirm workforce-tenant User Administrator permissions, guest self-service
      signup configuration, email OTP, app registrations and API consent.
- [ ] Obtain separate provisioning approval.
- [ ] Validate configuration before deployment.
- [ ] Provision, deploy, and verify real email login and public HTTPS gameplay.

## Launch acceptance

Verify missing/invalid-token rejection, account isolation, two-device progress
merging, failed-save retry, tied leaderboard ranks, game-data deletion, and
desktop WebGPU gameplay. Record actual deployment evidence before claiming success.

## Azure context and capacity

- Subscription: Azure for Students (user confirmed).
- Location: Switzerland North (user requested; policy allows it; Flex supported).
- Initial quota CLI check failed with `MissingRegistrationForResourceProvider`.
  The user approved registering `Microsoft.Quota`; registration completed.
- Storage quota CLI: 1 used of 250 accounts in Switzerland North; adding two gives
  3/250. Supporting providers are registered.
- Web quota CLI and native regional usage expose App Service SKU/core quotas but
  no FC1/regional Flex-memory entry. Do not equate this absence with available
  capacity. Actual Flex capacity/eligibility remains unverified.
- Static Web Apps excluded: provider locations do not intersect allowed regions.
- The CIAM directory location restriction does not apply to the approved route:
  no new `ciamDirectories` resource is needed. Workforce-tenant self-service
  sign-up and email OTP are documented, but tenant-level settings, SPA/API app
  registrations, and real code delivery remain unverified.
- Read-only Graph inspection confirmed guest invitations are permitted by current
  tenant policy, but reading `authenticationFlowsPolicy` was denied because the
  current CLI token lacks `Policy.Read.All` or
  `Policy.ReadWrite.AuthenticationFlows`. A User Administrator must enable guest
  self-service sign-up and configure the email-OTP user flow.
- Players will be guest accounts in the existing workforce directory; tenant
  administrators can see and manage those identities. The user approved this
  arrangement. No tenant settings or application registrations have been changed.

Planned resources in a dedicated resource group:

| Resource | Count |
| --- | ---: |
| StorageV2 Standard LRS accounts | 2 |
| User-assigned managed identity | 1 |
| FC1 plan / Linux Function app | 1 each |
| Log Analytics workspace / Application Insights | 1 each |
| Table / private deployment container / public website container | 1 each |
| Budget with 50% and 100% actual-cost alerts | 1 |

Use 512 MB per instance, maximum two on-demand instances, zero always-ready
instances, 30-day log retention and a best-effort 0.1 GB/day ingestion cap.
No SQL server, VM, custom domain, email sender, paid gateway or CDN.

## Local validation evidence (2026-12-09)

| Check | Result |
| --- | --- |
| Focused account/progress/tutorial/API unit tests | 22 passed |
| Account bootstrap and tutorial browser tests | 9 passed |
| Frontend and API typecheck | Passed |
| Production frontend build with configured public identifiers | Passed |
| API TypeScript build and compiled entry import | Passed |
| Bicep compilation (no resource creation) | Passed |
| Local Functions HTTP profile without token / leaderboard with malformed token | 401 / 401, no-store |
| Browser smoke: local Title, tutorial, Workbench, Board | UI flow reached all 14 Levels; headless WebGPU emitted texture/device-loss diagnostics |
| Browser smoke: configured production signed-out `?task=car` | Login gate shown, gameplay hidden |
| Workforce authority and self-registration UI | Production bundle uses tenant-specific workforce authority; sign-in button advertises self-registration without a pre-invitation |

These are not live-Azure or real-email acceptance results. The login/browser tests
mock identity/API responses; token tests sign test tokens locally, and store tests
use an in-memory implementation. Re-run end to end against the provisioned services.
The same headless WebGPU diagnostics reproduce with a direct-main entry bypassing
the new account bootstrap; they are not resolved or treated as a successful
rendering acceptance check. Verify rendering on the target desktop browser.

## Cost basis

Swiss retail prices checked 2026-12-09: Flex USD 0.000037/GB-second and
USD 0.000004/10 executions; Standard LRS Tables USD 0.0812/GB-month and roughly
USD 0.00036-0.000396/10,000 operations; Log Analytics analytics ingestion USD
3.289/GB before benefits. At the nominal 0.1 GB/day cap, 31 days of logs would be
about USD 10.20 before benefits, excluding overshoot and other resources.

For illustration, 100,000 one-second requests at 512 MB cost about USD 1.89 in
compute/request charges before grants. Storage, transfer, logs, identity overages,
taxes and exchange rates are additional. Confirm actual billing currency, grant
eligibility, budget amount and alert recipients before provisioning. This is not
a guaranteed CHF 20/month cap.

## Sources

- [Storage static websites](https://learn.microsoft.com/en-us/azure/storage/blobs/storage-blob-static-website)
- [Flex Consumption](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan)
- [Workforce tenant self-service sign-up](https://learn.microsoft.com/en-us/entra/external-id/self-service-sign-up-user-flow)
- [External ID email one-time passcode](https://learn.microsoft.com/en-us/entra/external-id/one-time-passcode)
- [External ID pricing for workforce guest users](https://learn.microsoft.com/en-us/entra/external-id/external-identities-pricing)
- [Functions pricing](https://azure.microsoft.com/en-us/pricing/details/functions/)
