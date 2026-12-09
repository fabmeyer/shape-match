# Azure deployment

Approved scope: [#46](https://github.com/fabmeyer/shape-match/issues/46),
[ADR 0003](adr/0003-online-accounts-and-deployment.md). Preparation state and launch
evidence belong in [the deployment plan](../.azure/deployment-plan.md).

**Not deployed yet.** Entra directory configuration and resource provisioning
require separate approval. Prefer
Switzerland North; Swiss-only data residency is not required. Azure for Students
credit/expiry restrictions apply.

## Components and trust

The public Vite build runs on a Storage static website. A separate Functions Flex
Consumption API stores profiles in private Table Storage using managed identity.
The website's public assets contain no credentials. Login gates normal gameplay;
the API, not the UI or CORS, protects personal progress and leaderboard operations.

Players self-register and sign in using email one-time codes on Microsoft-hosted
Entra External ID pages. No administrator invitation is sent; each player becomes
a guest account in the existing workforce directory, where tenant administrators
can see and manage the account. The SPA requests a delegated API **access token**
using MSAL. The API verifies signature, issuer, audience, expiry, scope and
authorized client. Do not send ID tokens to the API, use Microsoft-account-only
built-in login, or build an email sender/password database.

Progress includes Best, derived Solved/unlocked Board state, and tutorial
completion/skipping. It does not include unfinished edits or anonymous browser
progress. Local pending saves are account-isolated. They survive closing the tab
only when browser storage is available and retained. Other devices receive saved
results on login/reload or **Sync now / retry**. Errors remain visible; **Sign in
again** renews authentication when silent token acquisition cannot proceed.

The leaderboard scans the small course-sized set of profiles, totals Best Stars,
and ranks ties 1, 1, 3. Client-reported grades are not cheat-proof. Nicknames are
non-unique, 2-24 ASCII letters/numbers/spaces/underscores/hyphens, beginning with a
letter or number. No email or internal account key is returned by leaderboard APIs.

Deleting a game profile removes achievements and leaderboard participation. A
minimal pseudonymous tombstone/generation prevents stale clients from restoring
deleted achievements. The separate login identity remains until an administrator
deletes it in Entra; Entra's deleted-user recovery period is 30 days. The game has
no tenant-wide Graph user-write permission. Identify an administrator/contact
channel for identity-deletion requests; do not describe profile deletion as identity
deletion.

## Local development and checks

```bash
npm ci
npm --prefix api ci
npm run typecheck
npm test
npm run build
npm run build:api
npm run dev
```

With no online environment settings, the Vite **development** server retains the
original anonymous/local-storage game. A production build without complete online
settings instead displays a configuration error and does not start gameplay.

For account development, copy [`.env.example`](../.env.example) to `.env.local`,
replace its public identifiers and use `VITE_API_URL=http://localhost:7071/api`.
Register `http://localhost:5173/` as an SPA redirect URI. Never put secrets in Vite
variables: they are public build-time values.

For the API, create the ignored `api/local.settings.json`:

```json
{
  "IsEncrypted": false,
  "Values": {
    "FUNCTIONS_WORKER_RUNTIME": "node",
    "AUTH_ISSUER": "EXACT_WORKFORCE_TENANT_ISSUER_FROM_DISCOVERY",
    "AUTH_JWKS_URI": "EXACT_HTTPS_JWKS_URI_FROM_DISCOVERY",
    "AUTH_AUDIENCE": "API_APPLICATION_CLIENT_ID",
    "AUTH_CLIENT_ID": "SPA_APPLICATION_CLIENT_ID",
    "AUTH_SCOPE": "play",
    "TABLE_ENDPOINT": "https://PRIVATE_ACCOUNT.table.core.windows.net",
    "TABLE_NAME": "Players"
  },
  "Host": { "CORS": "http://localhost:5173" }
}
```

`DefaultAzureCredential` uses the developer's Azure CLI login locally and the
assigned managed identity in Azure. The developer needs explicit Table Data
Contributor access to the development table. Do not use production profiles for
tests. Unit tests use an in-memory store and locally signed test tokens; they need
no Azure account.

```bash
npm run build:api
cd api
func start
```

## Identity prerequisites

These are administrator operations, **not** authorized by merely approving the
application code:

1. Use the existing workforce tenant associated with Azure for Students. No
   separate customer/CIAM tenant is required, avoiding the subscription's
   allowed-location restriction on `ciamDirectories`.
2. As a User Administrator, enable **guest self-service sign-up via user flows**
   in **Entra ID > External Identities > External collaboration settings**.
3. Ensure **Email one-time passcode** is enabled as an identity provider, then
   create a self-service sign-up user flow that offers email one-time passcodes.
   Associate the SPA with the flow. Players enter their own address; Microsoft
   emails the verification code and creates a guest account after successful
   sign-up—no manual invitation is needed.
4. Register a **SPA** and a separate **API** in the existing workforce tenant.
   Expose a delegated `play` API scope; grant the SPA permission to request it and
   consent as required.
   The API audience is the API application's client ID for v2 access tokens, not
   the full scope URI. Verify the actual token/discovery configuration before launch.
5. From the workforce tenant's OpenID discovery document, take the exact `issuer` and
   `jwks_uri` for API configuration. The SPA authority is
   `https://login.microsoftonline.com/TENANT-ID`; use the actual tenant metadata,
   not guessed issuer strings. Configure the self-service user flow for the SPA
   exactly as provided by the Entra admin center.
6. After the website endpoint exists, register its exact HTTPS root, including the
   trailing slash, as the SPA redirect URI and logout return URL.
7. Test actual code delivery, public self-registration, returning login and logout
   with an ordinary external email. A normal `az login` does not imply the
   User Administrator, app-registration or consent privileges required here.

Official [workforce self-service sign-up guide](https://learn.microsoft.com/en-us/entra/external-id/self-service-sign-up-user-flow),
[email one-time passcode guide](https://learn.microsoft.com/en-us/entra/external-id/one-time-passcode),
and [External ID billing guide](https://learn.microsoft.com/en-us/entra/external-id/external-identities-pricing).

## Infrastructure and deployment gates

[`infra/main.bicep`](../infra/main.bicep) creates two LRS storage accounts, one
user-assigned identity, an FC1 plan/Function app, a Log Analytics workspace,
Application Insights, RBAC assignments and a resource-group budget. It uses
512-MB instances, a maximum of two on-demand instances, zero always-ready instances,
30-day log retention, a best-effort 0.1 GB/day ingestion cap, sampling, and masked IPs.
No database passwords, shared-key access, public table access, SQL server, CDN or
custom domain are needed.

The template's website storage initially denies public blob-container access;
enabling the static website makes only its `$web` website endpoint anonymously
readable. The private storage account never has a static website. Shared-key
authentication remains disabled. Role propagation may take time: wait/retry
authorization failures, do not enable account keys to work around them.

Before any creation or tenant configuration:

- Confirm the subscription by name/ID and Switzerland North, role-assignment
  privileges, student-policy eligibility, regional resource/memory quotas and
  workforce-tenant User Administrator, app-registration and consent permissions.
- Register `Microsoft.Quota` only with approval if the quota CLI reports
  `MissingRegistrationForResourceProvider`; that is not proof of available quota.
- Check current prices, billing currency, grant eligibility and alert recipients.
  `monthlyBudget` is in the **subscription billing currency**, not automatically
  CHF. Confirm an amount no greater than the approved CHF 20 target after conversion.
- Run local compilation (`az bicep build --file infra/main.bicep --stdout`), then
  Azure validation/what-if with real identity parameters, and get provisioning
  approval. Do not pass placeholder identity values.

Keep contact emails and environment-specific parameters in an untracked local file.
At provisioning time, create a dedicated resource group in Switzerland North and
deploy the template at that scope. Required parameters: `authIssuer`, `authJwksUri`,
`apiAudience`, `spaClientId`, `monthlyBudget`, `budgetContactEmails`. The optional
`frontendOrigin` is initially empty, intentionally preventing browser API access
until the real origin is known.

After approved provisioning, using the template's actual output names:

1. Give the deployer the required web-storage data-plane role if not already held.
   Use Azure login/RBAC, not a storage key.
2. Enable the web account's static website and discover its actual endpoint:

   ```bash
   az storage blob service-properties update --account-name WEB_ACCOUNT \
     --auth-mode login --static-website --index-document index.html
   az storage account show --name WEB_ACCOUNT --resource-group RESOURCE_GROUP \
     --query primaryEndpoints.web --output tsv
   ```

3. Register that root URL in the SPA registration. Redeploy the same template with
   `frontendOrigin` set to the URL's origin **without** its trailing slash. This
   persists the exact CORS allowlist; never use `*` as a workaround.
4. Fill `.env.local` with the real public SPA/authority/scope/API values. Use the
   same API identifiers as the Function settings.
5. Build and publish the API with Node 24 and Functions Core Tools v4:

   ```bash
   npm --prefix api ci
   npm run build:api
   # Keep runtime dependencies included; --no-build disables remote rebuild.
   cd api
   func azure functionapp publish FUNCTION_APP --no-build
   cd ..
   npm run build
   az storage blob upload-batch --account-name WEB_ACCOUNT --auth-mode login \
     --destination '$web' --source dist --overwrite
   ```

   The API's compiled `dist/` contains the shared account/progression/Task modules.
   Its runtime `node_modules` must be included; do not publish only the entry file
   or request a remote TypeScript rebuild without the parent sources.
6. Verify an unauthenticated `GET API_URL/profile` returns **401**, then perform
   the complete launch acceptance checks in the deployment plan with two real
   accounts. A successful upload or an HTML 200 alone is not launch verification.

## Costs and shutdown

As checked on 2026-12-09, the Azure retail API lists Switzerland North Flex
on-demand execution at USD 0.000037/GB-second and USD 0.000004/10 executions before
applicable grants. Standard LRS Tables lists USD 0.0812/GB-month and roughly
USD 0.00036-0.000396/10,000 operations. These are unit prices, not a monthly quote.
Include website/Functions blob storage, operations, data transfer, logs, any
identity overages and currency/tax effects. No continuously allocated server is
required, but storage is not free just because compute scales to zero.

For illustration, 100,000 API requests at 512 MB and one second each cost about
USD 1.89 in execution/request charges **before** grants, plus storage, logs and
transfer. Real duration and traffic must be measured. Microsoft Entra External ID
has a free MAU tier for guest users; verify the current 50,000-MAU allowance and
subscription billing linkage before launch.

Budget notifications are delayed alerts, not a kill switch. Ingestion caps can
overshoot and do not limit compute/storage/network charges. Monitor the dedicated
resource group's actual cost after launch.

To pause gameplay, stop the Function and disable the public static website;
storage/log retention can still incur charges. To stop ongoing resource charges,
review and delete **only the dedicated Shape Match resource group**, with explicit
confirmation and a backup/export decision. This does not remove player guest
accounts from the shared workforce directory; have an administrator review and
remove those separately if needed. Do not delete the shared tenant or unrelated
resources.
