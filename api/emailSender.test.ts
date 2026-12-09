import { expect, it, vi } from 'vitest';
import { CommunicationEmailSender } from './emailSender.ts';

const beginSend = vi.hoisted(() => vi.fn());

vi.mock('@azure/communication-email', () => ({
  EmailClient: class {
    beginSend = beginSend;
  },
}));

vi.mock('./azureCredential.ts', () => ({ azureCredential: vi.fn() }));

it('sends the sign-in code with the application URL and greeting', async () => {
  beginSend.mockResolvedValue({
    pollUntilDone: async () => ({ status: 'Succeeded' }),
  });
  const sender = new CommunicationEmailSender('sender@example.com', 'https://email.example.com');

  await sender.sendCode('player@example.com', '123456');

  expect(beginSend).toHaveBeenCalledWith({
    senderAddress: 'sender@example.com',
    recipients: { to: [{ address: 'player@example.com' }] },
    content: {
      subject: 'Your Shape Match sign-in code',
      plainText: 'Your Shape Match sign-in code is 123456. It expires in 10 minutes. If you did not request it, you can ignore this email.\n\nVisit https://webpz6kzguf76kso.z1.web.core.windows.net/ to sign in.\n\nGreetings,\nShapeMatch GmbH',
    },
  });
});
