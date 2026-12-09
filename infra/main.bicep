targetScope = 'resourceGroup'

@description('Regional resources. The existing workforce tenant is not created here.')
param location string = 'switzerlandnorth'

@minLength(3)
@maxLength(12)
param prefix string = 'shapematch'

@description('Exact issuer from the workforce tenant OpenID discovery document.')
param authIssuer string
@description('Exact HTTPS jwks_uri from the same discovery document.')
param authJwksUri string
param apiAudience string
param spaClientId string
param apiScope string = 'play'

@description('Set to the website origin after enabling the static website; empty denies browser API access until configured.')
param frontendOrigin string = ''

@minValue(1)
@description('Monthly budget in the subscription billing currency, confirmed before provisioning. Alerts do not cap spending.')
param monthlyBudget int
@minLength(1)
@description('Alert recipients supplied at deployment, not committed to source control.')
param budgetContactEmails array
param budgetStartDate string = utcNow('yyyy-MM-01')

var suffix = uniqueString(subscription().subscriptionId, resourceGroup().id)
var tags = { application: 'shape-match', issue: '46' }
var packageContainer = 'function-releases'

// Based on the official TypeScript HTTP Flex template, without its optional VNet.
module identity 'br/public:avm/res/managed-identity/user-assigned-identity:0.4.1' = {
  name: 'api-identity'
  params: {
    name: '${prefix}-identity-${suffix}'
    location: location
    enableTelemetry: false
    tags: tags
  }
}

module website 'br/public:avm/res/storage/storage-account:0.33.4' = {
  name: 'website-storage'
  params: {
    name: 'web${suffix}'
    location: location
    skuName: 'Standard_LRS'
    kind: 'StorageV2'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    publicNetworkAccess: 'Enabled'
    enableTelemetry: false
    blobServices: {
      containers: [{ name: '$web', publicAccess: 'None' }]
    }
    tags: tags
  }
}

module data 'br/public:avm/res/storage/storage-account:0.33.4' = {
  name: 'private-storage'
  params: {
    name: 'data${suffix}'
    location: location
    skuName: 'Standard_LRS'
    kind: 'StorageV2'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    publicNetworkAccess: 'Enabled'
    enableTelemetry: false
    blobServices: {
      containers: [{ name: packageContainer, publicAccess: 'None' }]
    }
    tableServices: { tables: [{ name: 'Players' }] }
    roleAssignments: [
      {
        principalId: identity.outputs.principalId
        principalType: 'ServicePrincipal'
        roleDefinitionIdOrName: 'Storage Blob Data Owner'
      }
      {
        principalId: identity.outputs.principalId
        principalType: 'ServicePrincipal'
        roleDefinitionIdOrName: 'Storage Table Data Contributor'
      }
    ]
    tags: tags
  }
}

module plan 'br/public:avm/res/web/serverfarm:0.7.1' = {
  name: 'flex-plan'
  params: {
    name: '${prefix}-plan-${suffix}'
    location: location
    skuName: 'FC1'
    kind: 'linux'
    reserved: true
    zoneRedundant: false
    enableTelemetry: false
    tags: tags
  }
}

// The AVM workspace accepts only integer GB caps; this workload needs a 0.1 GB cap.
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${prefix}-logs-${suffix}'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
    workspaceCapping: { dailyQuotaGb: json('0.1') }
    features: { disableLocalAuth: true }
  }
}

module insights 'br/public:avm/res/insights/component:0.8.0' = {
  name: 'application-insights'
  params: {
    name: '${prefix}-insights-${suffix}'
    location: location
    workspaceResourceId: logs.id
    retentionInDays: 30
    disableLocalAuth: true
    disableIpMasking: false
    enableTelemetry: false
    roleAssignments: [
      {
        principalId: identity.outputs.principalId
        principalType: 'ServicePrincipal'
        roleDefinitionIdOrName: 'Monitoring Metrics Publisher'
      }
    ]
    tags: tags
  }
}

module api 'br/public:avm/res/web/site:0.24.1' = {
  name: 'account-api'
  params: {
    name: '${prefix}-api-${suffix}'
    location: location
    kind: 'functionapp,linux'
    serverFarmResourceId: plan.outputs.resourceId
    httpsOnly: true
    enableTelemetry: false
    managedIdentities: { userAssignedResourceIds: [identity.outputs.resourceId] }
    functionAppConfig: {
      runtime: { name: 'node', version: '24' }
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${data.outputs.serviceEndpoints.blob}${packageContainer}'
          authentication: {
            type: 'UserAssignedIdentity'
            userAssignedIdentityResourceId: identity.outputs.resourceId
          }
        }
      }
      scaleAndConcurrency: {
        instanceMemoryMB: 512
        maximumInstanceCount: 2
        alwaysReady: []
        triggers: { http: { perInstanceConcurrency: 4 } }
      }
    }
    siteConfig: {
      minTlsVersion: '1.2'
      cors: { allowedOrigins: empty(frontendOrigin) ? [] : [frontendOrigin], supportCredentials: false }
      ftpsState: 'Disabled'
    }
    configs: [{
      name: 'appsettings'
      retainCurrentAppSettings: false
      properties: {
        AzureWebJobsStorage__blobServiceUri: data.outputs.serviceEndpoints.blob
        AzureWebJobsStorage__credential: 'managedidentity'
        AzureWebJobsStorage__clientId: identity.outputs.clientId
        AZURE_CLIENT_ID: identity.outputs.clientId
        TABLE_ENDPOINT: data.outputs.serviceEndpoints.table
        TABLE_NAME: 'Players'
        AUTH_ISSUER: authIssuer
        AUTH_JWKS_URI: authJwksUri
        AUTH_AUDIENCE: apiAudience
        AUTH_CLIENT_ID: spaClientId
        AUTH_SCOPE: apiScope
        FUNCTIONS_REQUEST_BODY_SIZE_LIMIT: '16384'
        APPLICATIONINSIGHTS_CONNECTION_STRING: insights.outputs.connectionString
        APPLICATIONINSIGHTS_AUTHENTICATION_STRING: 'ClientId=${identity.outputs.clientId};Authorization=AAD'
      }
    }]
    tags: tags
  }
}

resource budget 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: '${prefix}-monthly'
  properties: {
    category: 'Cost'
    amount: monthlyBudget
    timeGrain: 'Monthly'
    timePeriod: { startDate: budgetStartDate, endDate: dateTimeAdd(budgetStartDate, 'P5Y') }
    notifications: {
      halfway: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 50
        thresholdType: 'Actual'
        contactEmails: budgetContactEmails
      }
      full: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 100
        thresholdType: 'Actual'
        contactEmails: budgetContactEmails
      }
    }
  }
}

output websiteStorageName string = website.outputs.name
output dataStorageName string = data.outputs.name
output apiName string = api.outputs.name
output apiUrl string = 'https://${api.outputs.defaultHostname}/api'
output tableEndpoint string = data.outputs.serviceEndpoints.table
