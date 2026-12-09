import { DefaultAzureCredential, ManagedIdentityCredential, type TokenCredential } from '@azure/identity';

export function azureCredential(): TokenCredential {
  if (process.env.AZURE_FUNCTIONS_ENVIRONMENT === 'Development') return new DefaultAzureCredential();

  const clientId = process.env.AZURE_CLIENT_ID;
  if (!clientId) throw new Error('AZURE_CLIENT_ID is required for managed identity authentication.');
  return new ManagedIdentityCredential(clientId);
}
