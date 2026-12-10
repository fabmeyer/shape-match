# Azure deployment plan

Status: Validated

## Signup monitoring preparation

The earlier deployment was validated separately. Signup-monitoring validation
has been rechecked after approved Azure Policy waivers.
The user chose a portal view without notifications and defines signup as a new
login created after successful email-code verification.

Approved approach: use the existing Azure Functions Application Insights
integration to emit a signup log event containing the normalized email address
when account creation succeeds, but not on subsequent sign-ins or concurrent
creation conflicts. The user explicitly approved storing email addresses in
monitoring logs after being informed that they remain after account deletion
until retention expires. The existing Application Insights retention is 30
days; exported copies may persist longer. The user requested no in-app notice;
privacy-notice and account-deletion obligations should be reviewed before deployment.
Document a portal query showing signup counts over time; include the effects of
sampling, retention, ingestion latency and missing historical events. Add
focused automated tests. No new Azure resources, email notifications, or
changes to the private data firewall are planned. Deploy the API after scoped
validation; never apply the root template while its unrelated drift remains
unresolved.

Signup-monitoring validation:
- [x] Check Node runtime, Azure authentication, Bicep validation and what-if.
- [x] Run focused tests, type-check and API build.
- [x] Verify applicable role assignments and record validation results.
- [x] Re-evaluate Azure Policy after the approved waivers.

### Approved policy waivers

The user confirmed policy-owner authorization and approved three resource-scoped,
90-day waivers under the existing `SecurityCenterBuiltIn` initiative:

- Website storage `webpz6kzguf76kso` and package storage `pkgpz6kzguf76kso`:
  the private-link and storage network-restriction audit definitions.
- VNet `shapematch-vnet-pz6kzguf76kso`: the Azure Firewall and enhanced DDoS
  protection audit definitions.

These are waivers, not remediations: the specified audit findings would be
exempted and their risks remain. They do not change resource network settings.
Record the rationale and expiration, check permissions, then re-evaluate
compliance. Do not waive unrelated definitions or the data account.
The three approved waivers were created and read back with only the specified
definition references. They expire on 2027-03-10 at 14:03:54 UTC. A completed
policy rescan shows exactly those six findings as exempt and no noncompliant
resources in the group. These waivers do not eliminate the underlying risks.

## Manual GitHub deployment preparation

The user approved a manually triggered GitHub deployment for both the frontend
and API, using a separate package-storage account instead of opening the player
data firewall. Provision an identity-authorized package container and a separate
GitHub OIDC deployment identity with resource-scoped roles. Keep player storage
default-deny, keep shared keys and anonymous Blob access disabled, and restrict
production runs to `main`. Build and test before deploying; upload versioned
frontend assets before the index. Switching the Function package location may
briefly interrupt service and must be validated and tested with rollback to the
existing location available. The user approved one production deployment test.
The `deployment-pipeline.bicep` and `deployment-access.bicep` modules were
validated and deployed separately; the root template remains unapplied because
its unrelated drift is unresolved.

On 2026-12-09, the `production` GitHub environment was verified to allow only
`main`. The package account, managed identity, federated credential, scoped
roles, and GitHub variables were configured. The Function package location was
changed using `az functionapp deployment config set`, and the approved direct
API deployment succeeded using `config-zip`. The original private package
container remains available for rollback. Runtime, scaling, identity, VNet
integration, and the app-settings fingerprint were unchanged. The private data
firewall remains default-deny; unauthenticated and invalid-token profile calls
returned 401, CORS preflight returned 204 with the website origin, and the
website returned 200. No sign-in email was sent. The merged GitHub workflow
subsequently deployed both API and frontend successfully after the federated
subject was corrected to GitHub's immutable owner and repository ID format.

The user approved replacing the original Entra/MSAL flow with an app-managed
email-code flow sent through Azure Communication Services (ACS) Email using an
Azure-managed sender domain. The user accepted the provider's 10-email/hour cap
and migration requirement: Microsoft plans to retire ACS Email on 2028-09-30.
The user approved and completed Microsoft.Communication provider registration,
provisioned the original 22 resources, and separately approved public hosting
and application deployment. The website is public. One earlier authorized
sign-in-code request timed out client-side; a separately approved follow-up
returned HTTP 202 in 7.5 seconds, and the user confirmed receipt. End-to-end
sign-in remains unverified. Do not send another code without separate approval.

- Website: https://webpz6kzguf76kso.z1.web.core.windows.net/
- API base: https://shapematch-api-pz6kzguf76kso.azurewebsites.net/api

## Current deployment status

The public website is serving at https://webpz6kzguf76kso.z1.web.core.windows.net/.
Its root, `index.html`, and a JavaScript asset return HTTP 200. The website
storage account's static website was enabled, but its `defaultAction: Deny`
firewall blocked the endpoint. With user approval, only that account's network
default was changed to `Allow`; blob public access and shared-key access remain
disabled. The private data account remains default-deny.

The API at https://shapematch-api-pz6kzguf76kso.azurewebsites.net/api returns
401 for an unauthenticated profile request. An invalid bearer-token request also
returns 401 after reading private session state, and CORS preflight returns 204
with the exact website origin. The Function is integrated with
`flex-integration`; both private endpoints are `Succeeded` and `Approved`, and
the Function identity's Blob, Table, ACS Email, and Application Insights roles
are present at their intended scopes. These checks do not complete real email
sign-in, cloud-save, or leaderboard acceptance. One earlier code request timed
out client-side; a separately approved follow-up returned HTTP 202 in 7.5
seconds. Confirm receipt before proceeding, and do not send another without
separate approval.

The full `main.bicep` preview still contains unrelated existing-resource
changes, so do not apply the root template. The approved networking module was
deployed separately. The networking baseline for two private endpoints and two
private DNS zones is about USD 15.60/month before DNS queries and data
processing; total spend could exceed the CHF 20/month alert budget.

References: [Flex Consumption VNet integration](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#configure-virtual-network-integration),
[secured storage networking](https://learn.microsoft.com/en-us/azure/azure-functions/configure-networking-how-to),
[Private Link pricing](https://azure.microsoft.com/en-us/pricing/details/private-link/),
and [Private DNS pricing](https://azure.microsoft.com/en-us/pricing/details/dns/).

## User-confirmed requirements

Confirmed in the #46 design interview on 2026-12-09. Switzerland North is
preferred for regional resources; Switzerland-only data residency is not required.
Resource creation and deployment were separately approved before execution.

- Public HTTPS site; single-player WebGPU game, with mandatory email-code login.
- Players enter an email and receive a one-time code from ACS. The app creates
  and manages its own accounts; no workforce-directory guest accounts or
  tenant-administrator setup is involved.
- Cloud-saved Best, Board progression, and tutorial completion; new accounts start
  fresh. No migration of anonymous progress or unfinished surface edits.
- Account-isolated local pending saves, explicit sync errors, monotonic merges.
- Signed-in leaderboard: nicknames, total Best Stars, competition ranks.
- Casual, client-reported grades; not a cheat-proof competition.
- Self-service deletion removes the login identity, all sessions, and game data.
- Remember a device for 30 days or until manual sign-out/expiry.
- Small course audience, planned ceiling CHF 20/month, budget alerts rather than
  a hard spending cap. Keep running until manually shut down.

## Architecture

- Azure for Students subscription, subject to eligibility and quota checks.
- Public Azure Storage static website with default HTTPS endpoint.
- Azure Functions Flex Consumption, no always-ready instances, with regional
  VNet integration for private storage access.
- Separate private storage account for Table Storage and Functions artifacts.
- One Flex integration subnet and a separate private-endpoint subnet; private
  DNS and private endpoints for the storage Blob and Table services.
- Managed identity and data-plane RBAC; no database passwords.
- ACS Email with a free Azure-managed sender domain and a Communication Services
  resource, both global resources. This is a temporary MVP only; migrate email
  delivery and authentication before 2028-09-30.
- Replace MSAL with app-managed OTP verification and opaque 30-day server-side
  sessions. Keep email private in the private storage account; do not return it
  in profiles or leaderboard responses.
- Add private `Accounts` and `AuthState` tables beside `Players`; `AuthState`
  holds one-time challenges and sessions. Use a cryptographically random
  six-digit OTP, 10-minute expiry, single use, at most five guesses, a per-address
  send cooldown, and a generic response that does not reveal whether an email is
  registered. Store only an HMAC of each code using a secure Function setting.
  Hash bearer session tokens at rest; account deletion revokes sessions and
  removes identity/progress.
- Function managed identity sends mail through ACS. Scope the ACS role assignment
  to the single Communication Services resource.
- Switzerland North for regional resources.
- Manual, repeatable deployment; minimal limited diagnostics; no custom domain.

## Deployment recipe

Bicep at `infra/main.bicep`, deployed at resource-group scope with Azure CLI.

## All validation checks pass

- Signup-monitoring validation:
  - [x] Core validation: CLI, authentication, Bicep build, validate and what-if.
  - [x] Bicep linting (optional).
  - [x] Azure Policy validation: approved waivers were verified after rescan.
- [x] Manual deployment setup: scoped package-storage and identity validation,
      Bicep lint, policy review, workflow validation, build and role review.
- [x] Validate and preview the deployment-access module. Repeat validation
      after its identity exists before applying the access roles.
- [x] Core validation (Azure CLI/authentication, Bicep build, target-group
      validation, and scoped network-module what-if review).
- [x] Bicep linting (`az bicep lint --file infra/main.bicep`).
- [x] Azure Policy validation for the additional network resources.

## Deployment and acceptance status

- [x] Implement and test authenticated API, synchronization, and account UI.
- [x] Generate the original Entra-based infrastructure and deployment
      instructions (to be revised after this plan is approved).
- [x] Implement and test app-managed email-code authentication and deletion.
- [x] Add ACS Email resources, sender configuration, and least-scope RBAC to Bicep.
- [x] Update deployment/ADR docs for ACS limitations and the migration deadline.
- [x] Verify subscription eligibility, regional quotas, and cost estimate.
- [x] User approved this revised implementation plan and separately approved
      Microsoft.Communication provider registration.
- [x] Register Microsoft.Communication; Azure CLI confirmed `Registered`.
- [x] Create `rg-shape-match` in Switzerland North and provision the approved
      22-resource infrastructure deployment.
- [x] User approved the secure Flex VNet/private-endpoint remediation and its
      estimated ongoing cost.
- [x] Register `Microsoft.App` and `Microsoft.Network` after explicit approval.
- [x] Add the approved VNet, private endpoints, private DNS, and Function
      integration to Bicep; local build and lint pass.
- [x] Provision the approved VNet, subnets, storage private endpoints, and DNS;
      integrate the Function and verify endpoint approvals and DNS links.
- [x] Confirm receipt of the separately approved follow-up email code.
- [ ] Verify sign-in, rate-limit behavior, account deletion, and 30-day session
      expiry against a real ACS resource. Do not send another code without
      separate approval.
- [x] Verify the Function can read private session state: an invalid bearer
      token reaches the Table lookup and returns the expected 401. The Function
      identity has the expected scoped Blob and Table data roles.
- [x] Obtain separate provisioning approval.
- [x] Validate the Bicep template against the approved target group and review
      the initial what-if preview. Function CORS was configured after the website
      origin became available.
- [x] Provision the approved infrastructure and verify resource state and live RBAC.
- [x] Enable public static hosting and publish frontend/API code.
- [x] Verify public HTTPS website, API route behavior, and CORS preflight after
      opening only the website account's network default.
- [ ] Complete an end-to-end email-code sign-in, cloud-save, and leaderboard
      acceptance test after approval for one real test email.

## Pre-deployment validation checks

- [x] Core validation (Azure CLI, authentication, Bicep compile, target-scope
      validate and what-if): passed in the approved dedicated resource group.
- [x] Bicep linting (`az bicep lint --file infra/main.bicep`): passed.
- [x] Rebuild and lint Bicep after adding the approved network configuration:
      passed with no warnings and no Azure changes.
- [x] Azure Policy validation: the subscription's allowed-location policy permits
      Switzerland North and explicitly exempts `global`; Bicep regional resources
      use Switzerland North and ACS resources use `global`.
- [x] Static role-assignment review: the Function identity has
      `Storage Table Data Contributor` and `Storage Blob Data Owner` on the private
      storage account, `Communication and Email Service Owner` on the single
      Communication Service resource, and `Monitoring Metrics Publisher` on the
      Application Insights component. These are scoped to the resources the
      Function uses. Private endpoint networking is deployed so the Function
      can reach host Blob storage and the app's Tables.
- [x] Register `Microsoft.App` and `Microsoft.Network`; Azure CLI confirmed both
      providers are `Registered` after explicit user approval.
- [x] Node.js runtime check: Functions uses Node 24, GA and supported on Flex
      Consumption; `api/package.json` supports Node >=22. Microsoft documents
      Node 24 support through 2028-04-30
      ([supported languages](https://learn.microsoft.com/en-us/azure/azure-functions/supported-languages)).
- [x] Build verification: frontend with a placeholder HTTPS Function URL and
      API build both pass.

## Section 7: Validation Proof

- 2026-12-10, signup monitoring: deployed the locally built API package to the
  existing Function (deployment ID `5507a141-356c-49d4-a87a-8901aad7dbbe`).
  Node 24 loaded the isolated production package; Azure zip deployment and
  trigger sync succeeded. The public website returned 200, unauthenticated
  profile returned 401, and an invalid verification request returned 400.
  All four Function routes were registered. No email was sent and a real
  signup event has not yet been verified. This deployed local uncommitted code;
  a GitHub deployment from an older `main` can overwrite it.
- Live role verification: the Function identity retains Table Data Contributor
  and Blob Data Owner on the private data account, Blob Data Contributor on the
  package account, Communication and Email Service Owner on ACS, and
  Monitoring Metrics Publisher on Application Insights. The private data
  firewall remains default-deny and shared-key access remains disabled.
- 2026-12-10, approved waiver validation: all three resource-scoped
  90-day waivers were read back with the intended initiative references and
  expiry. A completed resource-group policy rescan returned zero noncompliant
  resources; the six approved findings show `Exempt`, not remediated.
- 2026-12-10, signup monitoring: Node 24.24.0 type-check, 12 targeted
  authentication and route tests, frontend build and API build passed. The
  existing Function runs Node 24. Azure CLI authentication, Bicep compilation,
  resource-group validation, what-if and lint succeeded. What-if reported
  substantial unrelated changes, including removals; do not apply the root
  template. Static review found the existing resource-scoped Table, Blob, ACS,
  monitoring and deployment roles; this change adds no role assignments.
- Azure Policy reported four existing noncompliant resources: the three storage
  accounts and VNet. Findings cover private link, storage network restrictions,
  DDoS protection and routing internet traffic through Azure Firewall.
  Remediation is outside the approved application-only deployment scope and
  could change networking or incur cost. No deployment was performed.
- Follow-up investigation: all reported policy effects are `audit` or
  `auditIfNotExists`, not deny. The validation process is blocked, but those
  audit effects do not themselves deny deployment. The data storage finding was
  evaluated on 2026-12-09 at 17:36 UTC and reported zero private endpoint
  connections; the account now has approved Blob and Table connections and a
  default-deny firewall. The user-approved 2026-12-10 rescan completed and
  confirmed the data account is compliant.
  The website and package storage accounts intentionally allow public network
  access; restricting them without an alternative access path would disrupt the
  public site or deployments. They remain noncompliant after the rescan, as
  does the VNet, which has no DDoS plan or firewall routes.
  Review targeted, documented policy exemptions with the policy owner or plan
  architectural remediation and costs; do not disable policies or modify the
  networking without separate approval.
- 2026-12-09T20:17+01:00: manual GitHub workflow run
  `https://github.com/fabmeyer/shape-match/actions/runs/48383073309` succeeded
  on its second attempt. The first attempt failed before deployment because
  GitHub issued an immutable-ID OIDC subject. The federated credential and
  Bicep were corrected to match the verified owner and repository IDs; the
  retry authenticated, deployed the API and published the website. Profile
  checks returned 401, CORS preflight returned 204, and the published index,
  scripts, stylesheets and font returned 200 with appropriate content types.
  The player-data firewall remains default-deny. No sign-in email was sent.
- The corrected package module compiled, linted and passed Azure validation.
  Its post-provisioning what-if reported additional modifications and
  deletions, so do not reapply it without reviewing and resolving that drift.
- 2026-12-09T19:58+01:00: scoped package and access modules deployed
  successfully. The access module passed validation again after identity
  creation. Live role listings confirmed Blob Data Contributor for the runtime
  on the package account and for the GitHub identity on the package and
  website containers, plus Website Contributor on the Function. The GitHub
  identity had no player-data roles. Package-account shared keys and anonymous
  Blob access are disabled; the player-data account remains default-deny.
- 2026-12-09T19:51:48+01:00, manual deployment preparation: the Bicep validation
  helper (`validate-deployment.sh --scope group`) passed for each
  scoped module. The package module preview creates the package account,
  container, GitHub identity, federation and package roles, with no modifications
  or deletes. The access module preview creates the website-container and
  Function role assignments. Revalidate it after identity creation.
- Root and scoped Bicep lint and workflow actionlint passed. Node 24.23.0
  typechecks, 250 unit tests, six account browser tests, and both production
  builds passed. Live Function configuration specifies Node 24, supported on
  Flex Consumption; both package engine constraints allow it.
- The production GitHub environment was created and read back with custom
  branch policies enabled and exactly one allowed branch, `main`.
- Policy review found the same inherited MFA, region restriction, and Security
  Center audit policies described below. Switzerland North is permitted.
- Static role review: the Function runtime identity receives Blob Data
  Contributor on the dedicated package account; the GitHub identity receives
  Blob Data Contributor on the package and website containers and Website
  Contributor on the single Function App. Website Contributor permits broad
  modifications to that Function. Verify the actual assignments and propagation
  after deployment. No GitHub identity role is granted on player-data storage.
- `az account show --query "{subscriptionName:name,state:state}"`: Azure for
  Students, Enabled.
- `az provider show --namespace Microsoft.Communication --query registrationState`:
  `Registered` after explicit user approval.
- `az group create --name rg-shape-match --location switzerlandnorth`:
  succeeded after explicit approval. The approved `shape-match-infra`
  deployment subsequently provisioned 22 resources.
- `az bicep build --file infra/main.bicep --stdout`: passed; no deployment.
- `az bicep lint --file infra/main.bicep`: passed.
- Azure's `validate-deployment.sh` against `rg-shape-match`: `OVERALL: PASS`;
  target-scope `validate` passed and `what-if` previewed 22 creates, 0 modifies,
  and 0 deletes. This did not deploy those resources.
- 2026-12-09T18:34:32+01:00: the Bicep validation helper was rerun against
  `rg-shape-match` with the protected parameters file and Azure for Students
  subscription. CLI authentication, Bicep compilation, target-scope validation,
  and what-if all passed. Its summary reported 30 creates, 20 modifies, and 9
  deletes. The detailed preview showed the approved VNet, private endpoints,
  private DNS, and Function VNet integration, but also property changes to
  existing email sender, budget, Application Insights/identity, storage, plan,
  and Function App resources. It showed no whole-resource deletions, but did
  show property-level deletions. This preview was not applied; isolate these
  unrelated changes before provisioning.
- 2026-12-09T18:38:48+01:00: after extracting the networking resources into
  `infra/modules/private-storage-network.bicep`, both the full template and the
  scoped module compiled and linted without warnings. The full-template helper
  still reports 30 creates, 20 modifies, and 9 deletes, so it remains
  unapproved for deployment. The scoped-module helper passed target validation
  and reported 12 creates, 0 modifies, and 0 deletes; the detailed preview
  contained only network-resource creates and `Ignore` entries for existing
  resources. Subscription VNet inventory returned no existing VNets, so the
  approved `10.254.0.0/24` range has no detected overlap. No Azure resources
  were changed by validation.
- 2026-12-09T18:42:05+01:00: Azure Policy assignment listing for
  `rg-shape-match` found the subscription's allowed-location policy, inherited
  MFA enforcement for resource writes/deletes, and the Security Center audit
  assignment. The allowed-location parameters include `switzerlandnorth`; the
  policy explicitly exempts `global` from denial. The scoped network's regional
  resources use Switzerland North and its DNS zones use `global`. No policy
  conflict was found for this scope; the deployment will use the logged-in
  interactive identity subject to the inherited MFA requirement.
- `npm run build && node --version`: frontend production build passed using local
  Node v26.12.1.
- `npm run typecheck && npm run build:api`: passed.
- `npm run typecheck`: passed.
- `npm test`: 250 tests passed (24 files).
- `npm run test:gpu`: 120 tests passed (5 files).
- `VITE_API_URL=https://shape-match-api.azurewebsites.net/api npm run build`:
  passed; output includes the sign-in flow and game renderer bundles.
- `npm run build:api`: passed.
- After switching Azure adapters to `ManagedIdentityCredential` in production
  and `DefaultAzureCredential` only in local Functions Development,
  `npm --prefix api run typecheck`, `npm --prefix api run build`, and `npm test`
  passed again.
- Azure Policy assignment `sys.regionrestriction`: Switzerland North allowed;
  policy rule explicitly excludes `location == global` from denial.
- Validation used a mode-0600 temporary parameters file containing a generated
  random OTP pepper, the approved budget contact and the CHF 20 alert amount. The
  temporary file and generated `infra/main.json` were removed after validation.
- The deployment uses a separate owner-only parameters file outside the
  repository; it contains the OTP pepper, budget recipient and website origin.
  Do not commit or expose it.
- `az deployment group create --name shape-match-infra --resource-group
  rg-shape-match`: `Succeeded`; outputs include API base
  `https://shapematch-api-pz6kzguf76kso.azurewebsites.net/api`, website storage
  `webpz6kzguf76kso`, and data storage `datapz6kzguf76kso`.
- The final-origin Bicep what-if showed 13 modifications, 8 unchanged resources,
  and 4 unsupported role-assignment previews. It was not applied. The necessary
  Function CORS origin was set directly with `az functionapp cors add` to avoid
  unrelated resource drift.
- Live Function identity roles verified: Storage Blob Data Owner and Storage
  Table Data Contributor on the private data account; Communication and Email
  Service Owner on the Communication Service.
- Deployer roles were separately approved and are scoped to the website storage
  account and the private `function-releases` container.
- API deployment succeeded; Functions trigger synchronization listed the
  authentication routes and the catch-all account route. `GET /api/profile` and
  `GET /api/leaderboard` return 401 without a session; an empty
  `POST /api/auth/request-code` returns 400 without sending email.
- Website upload completed; its root returned HTTP 200 with the Shape Match
  page. API preflight from the public origin returned HTTP 204 with the matching
  `Access-Control-Allow-Origin`.
- The private data account remains `defaultAction: Deny`; the website account is
  `Allow` with no IP or VNet rules so the static website is public. Both accounts
  still have `allowBlobPublicAccess: false` and shared-key access disabled. The
  website's Blob endpoint rejects anonymous access with
  `409 PublicAccessNotPermitted`.
- The website storage's `blobServices/default` ARM state (API `2025-08-01`)
  reports static website enabled with `index.html` as the index document. The
  `$web` container contains six published files.
- After the website-only firewall update, public `GET /` and `/index.html` and a
  JavaScript asset returned `200`; API `GET /api/profile` returned `401` in
  3.72 seconds; CORS preflight returned `204` with the exact website origin.
  An invalid bearer token also returned `401` after the API's private Table
  session lookup, without sending email or changing account data.
- Live network verification: both private endpoints report `Succeeded` and
  `Approved`; the Function VNet integration is on `flex-integration`. Live
  identity role listing confirms Storage Blob Data Owner and Storage Table Data
  Contributor on the private account, Communication and Email Service Owner on
  the Communication Service, and Monitoring Metrics Publisher on App Insights.
- After setting website `networkAcls.defaultAction: 'Allow'` in the root Bicep,
  `az bicep build --file infra/main.bicep --stdout` and
  `az bicep lint --file infra/main.bicep` passed. The full root template was not
  deployed because its what-if still contains unrelated drift.
- The first authorized live code request timed out client-side after 40 seconds
  with no HTTP response. After separate approval, one follow-up request returned
  HTTP 202 in 7.5 seconds, and the user confirmed receipt. Successful sign-in,
  account persistence, cloud saves, and leaderboard behavior remain unverified.
  Do not send another code without separate approval.

## Launch acceptance

Pending live acceptance: confirm receipt for the single authorized code request
and complete sign-in; then verify code expiry, one-time use, maximum attempts,
address throttling, generic responses, session expiry/revocation, whole-account
deletion, invalid-token rejection, account isolation, two-device progress
merging, failed-save retry, tied leaderboard ranks, and desktop WebGPU gameplay.
Do not send another test code without separate approval. Record actual
deployment evidence before claiming full launch acceptance.

## Azure context and capacity

- Subscription: Azure for Students (user confirmed).
- Location: Switzerland North (user requested; policy allows it; Flex supported).
- Initial quota CLI check failed with `MissingRegistrationForResourceProvider`.
  The user approved registering `Microsoft.Quota`; registration completed.
- Storage quota CLI: 1 used of 250 accounts in Switzerland North; adding two gives
  3/250. Supporting providers are registered.
- `az functionapp list-flexconsumption-locations` confirms Switzerland North.
  Microsoft documents a 15-core default regional Flex quota for Azure for
  Students. Azure Resource Graph found zero existing FC1 plans in the
  subscription; the planned maximum of two 512-MB instances uses 0.5 cores.
  Capacity was checked before provisioning; recheck before any scale-up.
- Static Web Apps excluded: provider locations do not intersect allowed regions.
- `Microsoft.Communication` is `Registered`; the ACS Communication Service,
  Email Service and managed sender domain are provisioned in `rg-shape-match`.
  One approved live email request was attempted; delivery remains unverified
  after a client-side timeout.
- Azure Quota CLI returns `BadRequest` for the global Microsoft.Communication
  quota scope. Azure Resource Graph finds zero existing Communication Services,
  Email Services, or Email domains. Official service limits document an
  Azure-managed-domain send cap of 5/minute and 10/hour per subscription; these
  limits cannot be increased for managed domains. Do not send another live test
  code without separate approval.
- ACS resources use `global`; the assigned allowed-location policy explicitly
  exempts global resources. The Communication Services data location is
  configured separately from its ARM `location`; confirm a supported European
  value during Bicep validation.
- Microsoft currently permits onboarding new ACS Email resources, but warns
  availability may change during the retirement period.

Planned resources in a dedicated resource group:

| Resource | Count |
| --- | ---: |
| StorageV2 Standard LRS accounts | 2 |
| User-assigned managed identity | 1 |
| FC1 plan / Linux Function app | 1 each |
| Log Analytics workspace / Application Insights | 1 each |
| Tables (`Players`, `Accounts`, `AuthState` for challenges/sessions) | 3 |
| Private deployment container / public website container | 1 each |
| ACS Communication Service / Email Service / Azure-managed domain | 1 each |
| Flex VNet / integration and private-endpoint subnets | 1 / 2 |
| Storage private endpoints (Blob and Table) | 2 |
| Private DNS zones / VNet links / endpoint zone groups | 2 each |
| Budget with 50% and 100% actual-cost alerts | 1 |

The original deployment created 22 resources. The approved networking fix adds
11 resources, for 33 planned resources total.

Use 512 MB per instance, maximum two on-demand instances, zero always-ready
instances, 30-day log retention and a best-effort 0.1 GB/day ingestion cap.
No SQL server, VM, custom domain, Key Vault, paid gateway or CDN.

## Resource quota assessment

| Resource type | Current usage | Planned | Limit / available capacity | Result |
| --- | ---: | ---: | --- | --- |
| `Microsoft.Storage/storageAccounts` in Switzerland North | 1 | 2 | 250 per region; total 3/250 | Within limit |
| Flex Consumption in Switzerland North | 0 FC1 plans | 2 x 512 MB max | Azure for Students default 15 cores; planned peak 0.5 cores | Within documented quota; recheck at deployment |
| `Microsoft.Communication/communicationServices` (global) | 0 | 1 | Quota API unsupported; no resource-count quota published | Email service limit applies below |
| `Microsoft.Communication/emailServices` and `/domains` (global) | 0 | 1 each | Quota API unsupported; no resource-count quota published | Email service limit applies below |

`Microsoft.Quota` data and Azure Resource Graph were used for available count
checks. The Microsoft.Communication quota API returns `BadRequest`; Resource
Graph showed no existing ACS resources before provisioning. The Azure-managed sender is limited
subscription-wide to 5 emails/minute and 10/hour, with no quota increase for
managed domains. The regional policy allows the ACS resources because it exempts
`global`. Initial provider registration and provisioning are complete; the
network-remediation provider registrations are complete, but its resources are
not yet provisioned. Resources outside this dedicated group will not be modified.

## Implementation validation

| Check | Result |
| --- | --- |
| Unit tests | 250 passed (24 files) |
| Browser tests | 120 passed (5 files) |
| Frontend and API typecheck | Passed |
| Frontend build with a placeholder HTTPS Function URL and API build | Passed |
| Bicep compilation (no resource creation) | Passed |

The unit and browser tests use in-memory/fake services and mocked API responses;
they are not real-email acceptance. The live public site, API routing and CORS
were smoke-tested after deployment. Verify code delivery, authenticated cloud
behavior and desktop WebGPU rendering before claiming full launch acceptance.
Headless WebGPU smoke tests have previously emitted texture/device-loss
diagnostics; these do not establish a successful rendering acceptance check.

## Cost basis

Swiss retail prices checked 2026-12-09: Flex USD 0.000037/GB-second and
USD 0.000004/10 executions; Standard LRS Tables USD 0.0812/GB-month and roughly
USD 0.00036-0.000396/10,000 operations; Log Analytics analytics ingestion USD
3.289/GB before benefits. At the nominal 0.1 GB/day cap, 31 days of logs would be
about USD 10.20 before benefits, excluding overshoot and other resources.

ACS Email pricing is usage-based: USD 0.00025 per email plus USD 0.00012/MB
transferred. At the managed-domain cap of 10 messages/hour continuously for 30
days (7,200 emails), that is about USD 1.80 plus transfer, before tax/currency
effects. The managed domain itself is free. ACS Email is a temporary choice:
Microsoft plans to retire it on 2028-09-30 and recommends against new workloads.

Azure Billing reports the subscription billing currency as CHF (Individual,
Free). The deployed budget alert is CHF 20/month; its recipient is held only in
the secure deployment parameters.

For illustration, 100,000 one-second requests at 512 MB cost about USD 1.89 in
compute/request charges before grants. Storage, transfer, logs, identity overages,
taxes and exchange rates are additional. The budget is an alert, not a guaranteed
CHF 20/month cap; monitor actual charges in Azure.

## Sources

- [Storage static websites](https://learn.microsoft.com/en-us/azure/storage/blobs/storage-blob-static-website)
- [Flex Consumption](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan)
- [ACS Email domain options](https://learn.microsoft.com/en-us/azure/communication-services/concepts/email/email-domain-and-sender-authentication)
- [ACS Email service limits](https://learn.microsoft.com/en-us/azure/communication-services/concepts/service-limits#email)
- [ACS Email pricing](https://learn.microsoft.com/en-us/azure/communication-services/concepts/email-pricing)
- [ACS retirement and migration guidance](https://learn.microsoft.com/en-us/azure/communication-services/acs-retirement-and-breaking-changes-guide)
- [ACS data residency and privacy](https://learn.microsoft.com/en-us/azure/communication-services/concepts/privacy)
- [Functions pricing](https://azure.microsoft.com/en-us/pricing/details/functions/)
