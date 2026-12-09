targetScope = 'resourceGroup'

param prefix string = 'shapematch'

var suffix = uniqueString(subscription().subscriptionId, resourceGroup().id)
var blobContributorRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
var websiteContributorRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'de139f84-1756-47ae-9be6-808fbbe84772')

resource deployIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: '${prefix}-github-${suffix}'
}

resource websiteStorage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: 'web${suffix}'
}

resource websiteContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' existing = {
  name: '${websiteStorage.name}/default/$web'
}

resource functionApp 'Microsoft.Web/sites@2023-12-01' existing = {
  name: '${prefix}-api-${suffix}'
}

resource deployWebsiteRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(websiteContainer.id, deployIdentity.id, blobContributorRole)
  scope: websiteContainer
  properties: {
    principalId: deployIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: blobContributorRole
  }
}

resource deployFunctionRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(functionApp.id, deployIdentity.id, websiteContributorRole)
  scope: functionApp
  properties: {
    principalId: deployIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: websiteContributorRole
  }
}
