# Azure deployment

The approved design for [#46](https://github.com/fabmeyer/shape-match/issues/46)
is an app-managed email-code sign-in flow, Azure Functions API, private Azure
Table Storage, and a public Azure Storage static website. Preparation and launch
evidence are tracked in [the deployment plan](../.azure/deployment-plan.md) and
[ADR 0003](adr/0003-online-accounts-and-deployment.md).

**The public static website is now serving successfully.** The public game is at
https://webpz6kzguf76kso.z1.web.core.windows.net/ and the API base is
https://shapematch-api-pz6kzguf76kso.azurewebsites.net/api. The website root,
index document, and JavaScript asset return HTTP 200. The API returns 401 for an
unauthenticated profile request and its CORS preflight returns 204 from the
website origin. A deliberately invalid session also returns 401 after the API
reads private session state. The user confirmed the follow-up code arrived;
end-to-end login, saved progress, and leaderboard behavior remain unverified.
Do not resend a code without separate approval.

The private data account remains default-deny with no IP/VNet rules, and the
Flex Function reaches it through private endpoints and private DNS. The website
account allows public network traffic so the static website endpoint can serve
the public game. Blob public access and shared-key access remain disabled on
both accounts. The root Bicep what-if contains unrelated existing-resource drift,
so make only scoped changes to existing resources and do not apply
`infra/main.bicep` until that drift has been resolved.

The `rg-shape-match` resources are in Switzerland North; Swiss-only data
residency is not required. The private data account stays default-deny. The
website and separate deployment-package accounts allow public network traffic;
all three disable shared keys and anonymous Blob access. Only the static
website content is intentionally anonymous.

## Architecture and account behavior

- The public Vite build is served over HTTPS by an Azure Storage static website.
- Azure Functions Flex Consumption exposes the API. It authenticates email-code
  requests and protects profile, leaderboard, logout and account-deletion routes.
  Its outbound traffic uses regional VNet integration to reach storage; public
  inbound API access remains enabled.
- Private Table Storage holds game profiles, email identities, one-time challenges,
  opaque sessions and the rolling email-send limit. The Function uses managed
  identity and data-plane RBAC; no storage key or database password is used.
  Private endpoints and private DNS cover the storage Blob and Table services.
- Azure Communication Services (ACS) Email sends codes from an Azure-managed
  sender domain. That domain is limited to 10 emails per hour per subscription
  (and 5 per minute); this is a small-audience MVP, not a bulk email service.
- The game requires email-code sign-in in production. A new account starts with a
  fresh Board; anonymous progress and unfinished edits are not imported.
- Saved Best results, tutorial state and nickname sync between devices.
  Account-scoped local pending saves can be retried after transient API errors.
- The signed-in-only leaderboard displays nicknames, total Best Stars and
  competition ranks (1, 1, 3). Grades are client-reported and are not cheat-proof.
- A player can delete their email login, sessions and game data. A cleared,
  pseudonymous progress tombstone remains to prevent stale devices restoring data.
- Browser sessions last 30 days or until sign-out. The bearer token is stored in
  browser `localStorage`, so an XSS flaw could expose it. The page's Content
  Security Policy restricts scripts and frames and permits network connections
  only to Azure Functions hosts and local development endpoints; review that
  policy if the API host or deployment changes. The game font is bundled locally
  so the dynamically loaded stylesheet works without third-party font access.

Microsoft plans to retire ACS Email on **2028-09-30**. This implementation is
temporary; choose and migrate to a supported email service before that date.
Sign-in emails link to the current public website URL in
[`api/emailSender.ts`](../api/emailSender.ts); update that link if the website
address changes.

## Signup monitoring

After deployment, the API logs `ShapeMatchSignupCreated` with the normalized
email address when verification creates a new login. Repeat sign-ins do not
produce this event. Account deletion does not delete the log. Application
Insights currently retains it for 30 days; exports or other retention settings
may keep copies longer. Restrict log and export access because these events
contain personal data.

In the existing Application Insights resource, open **Logs** to see recorded
signup events:

```kusto
traces
| where message startswith "ShapeMatchSignupCreated "
| extend email = tostring(parse_json(substring(message, strlen("ShapeMatchSignupCreated "))).email)
| project timestamp, email
| order by timestamp desc
```

For estimated daily totals, replace the last two lines with:

```kusto
| summarize estimatedSignups = sum(itemCount) by bin(timestamp, 1d)
| order by timestamp desc
```

Application Insights sampling can omit individual addresses and makes totals
estimates. Ingestion delays, telemetry loss, retention, and the daily ingestion
cap can also affect results. Earlier signups are not backfilled, and these logs
are not a complete or durable account inventory.

## Local development and validation

Install dependencies and run the local checks:

```bash
npm ci
npm --prefix api ci
npm run typecheck
npm test
npm run test:gpu
npm run build
npm run build:api
az bicep build --file infra/main.bicep --stdout
```

With no `VITE_API_URL`, `npm run dev` uses the existing anonymous/local-storage
game for development only. A production build without the API setting fails
closed behind the sign-in screen. To exercise online accounts locally, set
`VITE_API_URL=http://localhost:7071/api` in ignored `.env.local`, configure the
API as below, run `az login`, then start Vite and Azure Functions Core Tools.
Use a development Table Storage account and ACS resource; never test against
production player data. The local Azure CLI identity needs Table Data
Contributor and ACS email-send permissions on those development resources.

Create ignored `api/local.settings.json` with the following shape and actual
development values:

```json
{
  "IsEncrypted": false,
  "Values": {
    "FUNCTIONS_WORKER_RUNTIME": "node",
    "TABLE_ENDPOINT": "https://ACCOUNT.table.core.windows.net",
    "TABLE_NAME": "Players",
    "ACCOUNTS_TABLE_NAME": "Accounts",
    "AUTH_STATE_TABLE_NAME": "AuthState",
    "AUTH_OTP_PEPPER": "GENERATE-AND-SUPPLY-A-RANDOM-SECRET-OF-AT-LEAST-32-BYTES",
    "ACS_EMAIL_ENDPOINT": "https://RESOURCE.communication.azure.com/",
    "ACS_EMAIL_SENDER": "ShapeMatch@SENDER-DOMAIN"
  },
  "Host": { "CORS": "http://localhost:5173" }
}
```

`AUTH_OTP_PEPPER` is a secret used to derive email keys and code hashes. Generate
a different high-entropy value for each environment and never commit or expose
it in Vite variables. The API uses `ManagedIdentityCredential` with the configured user-assigned identity in Azure.
Locally, Functions Development uses `DefaultAzureCredential` and Azure CLI
credentials. Keep `.azure/deployment.parameters.local.json` ignored and
owner-readable only; it contains the OTP pepper and budget notification address.
Back up the OTP pepper securely: changing it would make stored email identities
unreachable.

## Infrastructure and deployment gates

[`infra/main.bicep`](../infra/main.bicep) defines three LRS storage accounts, three
Tables, a user-assigned managed identity, a Flex Consumption plan and Function,
ACS Communication and Email services, a managed sender domain, scoped RBAC,
Application Insights, Log Analytics, and a monthly budget alert. The approved
networking module adds a VNet, a `/27` Flex integration subnet, a separate
private-endpoint subnet, two storage private endpoints, and two private DNS
zones with their links and zone groups. The website account permits public
network access for its static website while keeping blob public access and
shared-key access disabled. The inbound API remains public; player tables stay
behind private storage access, while the separate Function package account
permits network access but requires identity authorization. The template uses 512-MB instances,
at most two on-demand instances, zero always-ready instances, 30-day log
retention, and a best-effort 0.1-GB/day ingestion cap.

These checks were completed before provisioning. Repeat them before deploying a
new environment:

- The target Azure subscription and a dedicated resource group.
- Provider registration for `Microsoft.Communication`, if required.
- Current subscription eligibility, regional quotas, policy, budget currency and
  alert recipients. The planned monthly budget is CHF 20; alerts are not a
  spending cap.
- The ACS managed-domain send limits and retirement date are acceptable.
- Secure values for the OTP pepper, monthly budget and alert recipients.

Compile Bicep locally before asking for provisioning approval:

```bash
az bicep build --file infra/main.bicep --stdout
```

Do not run `what-if` against a live resource group, provisioning or deployment
without separate approval. Use real values rather than placeholders for any
approved validation or deployment.

For the current recovery of the existing deployment, the approved
`infra/modules/private-storage-network.bicep` module has been deployed and the
Function integrated with `shapematch-vnet-pz6kzguf76kso/flex-integration`.
The website storage firewall is configured to allow public network traffic for
the public static website endpoint. Do not deploy the full root template while its
what-if reports unrelated changes; make only scoped changes to existing
resources.

For a new environment or an approved full deployment:

1. Enable the website storage account's static website and allow public network
   access to its endpoint. Keep the web and data storage accounts separate;
   leave the private data account default-deny and keep blob public access and
   shared-key access disabled.
2. Set Function CORS to the exact website origin (without a trailing slash).
   Review Bicep `what-if` before redeploying; if it shows unrelated drift, apply
   the scoped CORS change directly rather than changing unrelated resources.
3. Configure `VITE_API_URL` to the Function's `/api` endpoint and build/upload
   the static site. Configure the API's non-secret settings from the Bicep
   outputs; supply the OTP pepper securely at deployment time.
4. Build and publish the API with Node.js 24 and Functions Core Tools v4. Include
   runtime dependencies; do not publish only the entry file. For a locally
   built package, zip `api/host.json`, `api/package.json`, `api/node_modules`,
   and `api/dist` at the archive root before running
   `az functionapp deployment source config-zip`.
   The existing Function uses the separate package account; do not open the
   private player-data firewall for deployment.
5. Verify an unauthenticated `GET /api/profile` returns 401, then complete the
   launch acceptance checklist in the deployment plan with real email accounts.
   A successful upload or page HTTP 200 is not launch verification.

## Manual GitHub deployment

The `Deploy to Azure` GitHub Actions workflow is manually triggered from `main`
using **Actions → Deploy to Azure → Run workflow**. It tests and builds the
frontend and API, then deploys the Function before publishing versioned website
assets and the index. The build checks out the latest `main` and the deploy
job stops if `main` changed during the build. Rerun all jobs, not just failed
jobs, so the current attempt builds its own artifact. GitHub preserves the
workflow definition of the original run; to use workflow changes, start a new
run instead of rerunning an older one. The `production` GitHub environment must restrict
deployment branches to `main`. Its Azure federated identity is scoped to the
Function and the website and package containers; it has no player-data roles.
The OIDC subject includes GitHub's immutable owner and repository IDs; update
the federated credential and Bicep together if the repository is renamed or
transferred.

The workflow requires these GitHub Actions repository variables:

- `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and `AZURE_SUBSCRIPTION_ID` for OIDC.
- `AZURE_RESOURCE_GROUP`, `AZURE_FUNCTION_APP`, and `AZURE_FUNCTION_API_URL`.
- `AZURE_WEBSITE_STORAGE` and `AZURE_WEBSITE_URL`.

The Function now uses a separate identity-authorized package account with
public network access; player-data storage stays default-deny. A direct API
deployment and a manually triggered GitHub deployment have succeeded with this
configuration. Infrastructure changes remain separate from application
deployment; review scoped what-if results before reapplying any module.

If a package-location change needs to be rolled back, restore the previous
container with `az functionapp deployment config set`, using the prior storage
account `datapz6kzguf76kso`, container `function-releases`, and existing
user-assigned Function identity. The old container is retained. Verify API
health and the data firewall afterward; do not delete the old package or
open the private firewall as part of rollback.

## Wiping all player data

[`api/scripts/wipe-database.ts`](../api/scripts/wipe-database.ts) puts the game
back to state zero: it deletes every row in the AuthState, Accounts and Players
tables (sessions and sign-in state first). All players are signed out, the
leaderboard is empty, and everyone must sign up again. Browsers discard their
cached progress because the new profiles have a new generation. This cannot be
undone except from a backup.

Prerequisites: Node.js 22.18 or later (`nvm use` picks the repo's `.nvmrc`), `npm --prefix api ci`, and the Azure CLI
signed in (`az login`) with rights to read the Function's app settings and change
the data account's network rules. Your login also needs data access to the tables,
which the deployment does not grant to people:

```bash
az role assignment create --assignee "$(az ad signed-in-user show --query id -o tsv)" \
  --assignee-principal-type User --role "Storage Table Data Contributor" \
  --scope "$(az storage account show -g RG -n DATA_ACCOUNT --query id -o tsv)"
```

The role can take a few minutes to apply; remove it again when done. Then run:

```bash
cd api
node scripts/wipe-database.ts --resource-group RG --function-app APP --dry-run   # counts only
node scripts/wipe-database.ts --resource-group RG --function-app APP --backup ../wipe-backup.json
```

`AZURE_RESOURCE_GROUP` and `AZURE_FUNCTION_APP` can replace the two flags. The
script reads the table endpoint and names from the Function's app settings,
looks up your public IP (or takes `--ip`), adds it to the data account firewall
for the run and removes it afterwards, also after errors or Ctrl-C. It shows the
row counts and asks you to type the data storage account name before deleting
(`--confirm NAME` skips the prompt). `--backup` writes all rows, including email
addresses, to an owner-readable file: keep it private and delete it when no
longer needed. Run the wipe when no one is playing; rows written during the
wipe are removed in a repeat pass.

### Wiping the local development data

[`api/scripts/wipe-local-database.ts`](../api/scripts/wipe-local-database.ts) does
the same for the tables that the local API (`localhost:7071`) uses, so local
testing can start again from zero. It reads `TABLE_ENDPOINT` and the three table
names from `api/local.settings.json` (`--settings FILE` picks another file),
signs in like the local API with `DefaultAzureCredential` (your `az login`), and
does not touch any firewall. An Azurite endpoint (`http://127.0.0.1:10002/...`)
works too, using Azurite's well-known development key. Check the printed endpoint
before confirming: if `local.settings.json` points at production, this wipes
production.

```bash
cd api
npm run wipe-local-database -- --dry-run   # counts only
npm run wipe-local-database                # asks for the storage account name
```

`--backup FILE` and `--confirm NAME` work as above. Stop `func start` first, then
reload the game in the browser: cached progress is discarded, and you sign up
again.

## Cost and shutdown

The plan targets a CHF 20 monthly alert budget. Flex Consumption can scale to
zero, but storage, Tables, logs, network transfer and email delivery may still
cost money. Retail unit prices and Azure for Students credits change; recheck
current pricing and billing currency before provisioning. ACS Email charges per
email and transferred data in addition to the provider's send limit.

Budget notifications are delayed alerts, not a kill switch. Ingestion caps can
overshoot and do not limit compute, storage or network charges. Monitor the
dedicated resource group's actual cost after launch.

To pause gameplay, stop the Function and disable the public static website.
Storage and log retention can continue to incur charges. To stop ongoing
resource charges, review and delete only the dedicated Shape Match resource
group, with explicit confirmation and a backup/export decision.
