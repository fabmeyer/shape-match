targetScope = 'resourceGroup'

param location string = 'switzerlandnorth'
param prefix string = 'shapematch'
param githubRepositorySubject string = 'fabmeyer@24493253/shape-match@1452791649'

var suffix = uniqueString(subscription().subscriptionId, resourceGroup().id)
var blobContributorRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
var tags = { application: 'shape-match', issue: '46' }

resource runtimeIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: '${prefix}-identity-${suffix}'
}

module deployIdentity 'br/public:avm/res/managed-identity/user-assigned-identity:0.4.1' = {
  name: 'github-deployment-identity'
  params: {
    name: '${prefix}-github-${suffix}'
    location: location
    enableTelemetry: false
    federatedIdentityCredentials: [{
      name: 'github-production'
      issuer: 'https://token.actions.githubusercontent.com'
      audiences: ['api://AzureADTokenExchange']
      subject: 'repo:${githubRepositorySubject}:environment:production'
    }]
    tags: tags
  }
}

module packageStorage 'br/public:avm/res/storage/storage-account:0.33.4' = {
  name: 'deployment-package-storage'
  params: {
    name: 'pkg${suffix}'
    location: location
    skuName: 'Standard_LRS'
    kind: 'StorageV2'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    publicNetworkAccess: 'Enabled'
    networkAcls: {
      bypass: 'AzureServices'
      defaultAction: 'Allow'
      ipRules: []
      virtualNetworkRules: []
    }
    enableTelemetry: false
    blobServices: {
      containers: [{ name: 'function-releases', publicAccess: 'None' }]
    }
    tags: tags
  }
}

resource packageAccount 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: 'pkg${suffix}'
}

resource packageContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' existing = {
  name: '${packageAccount.name}/default/function-releases'
}

resource runtimePackageRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(packageAccount.id, runtimeIdentity.id, blobContributorRole)
  scope: packageAccount
  properties: {
    principalId: runtimeIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: blobContributorRole
  }
  dependsOn: [packageStorage]
}

resource deployPackageRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(packageContainer.id, resourceId('Microsoft.ManagedIdentity/userAssignedIdentities', '${prefix}-github-${suffix}'), blobContributorRole)
  scope: packageContainer
  properties: {
    principalId: deployIdentity.outputs.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: blobContributorRole
  }
  dependsOn: [packageStorage]
}

output packageContainerUrl string = '${packageStorage.outputs.serviceEndpoints.blob}function-releases'
output deployIdentityClientId string = deployIdentity.outputs.clientId
