import { EmailClient } from '@azure/communication-email';
import { azureCredential } from './azureCredential.ts';
import type { EmailSender } from './auth.ts';

export class CommunicationEmailSender implements EmailSender {
  private readonly client: EmailClient;

  constructor(private readonly senderAddress: string, endpoint: string) {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('ACS_EMAIL_ENDPOINT must be an HTTPS resource endpoint.');
    }
    this.client = new EmailClient(endpoint, azureCredential());
  }

  async sendCode(address: string, code: string): Promise<void> {
    const poller = await this.client.beginSend({
      senderAddress: this.senderAddress,
      recipients: { to: [{ address }] },
      content: {
        subject: 'Your Shape Match sign-in code',
        plainText: `Your Shape Match sign-in code is ${code}. It expires in 10 minutes. If you did not request it, you can ignore this email.\n\nVisit https://webpz6kzguf76kso.z1.web.core.windows.net/ to sign in.\n\nGreetings,\nShapeMatch GmbH`,
      },
    });
    const result = await poller.pollUntilDone();
    if (result.status !== 'Succeeded') throw new Error('ACS did not accept the sign-in email.');
  }
}
