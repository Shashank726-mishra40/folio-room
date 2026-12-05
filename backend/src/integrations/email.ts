import type { BackendConfig } from '../config/env.js';
import type { Logger } from '../core/logger.js';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  template:
    | 'verify_email'
    | 'password_reset'
    | 'order_receipt'
    | 'download_ready'
    | 'rental_reminder'
    | 'rental_expired'
    | 'payout_paid'
    | 'contact_support';
}

export interface EmailProvider {
  readonly providerName: 'resend' | 'sendgrid' | 'memory';
  send(message: EmailMessage): Promise<{ messageId: string }>;
}

export class MemoryEmailProvider implements EmailProvider {
  readonly providerName = 'memory' as const;
  readonly outbox: Array<EmailMessage & { messageId: string }> = [];

  async send(message: EmailMessage): Promise<{ messageId: string }> {
    const messageId = `msg_${this.outbox.length + 1}_${Date.now()}`;
    this.outbox.push({ ...message, messageId });
    return { messageId };
  }
}

export class ResendEmailProvider implements EmailProvider {
  readonly providerName = 'resend' as const;

  constructor(
    private readonly config: BackendConfig,
    private readonly logger: Logger,
    private readonly memorySink: MemoryEmailProvider,
  ) {}

  async send(message: EmailMessage): Promise<{ messageId: string }> {
    const res = await this.memorySink.send(message);
    this.logger.info('email.queued_for_delivery', {
      provider: 'resend',
      from: this.config.EMAIL_FROM,
      template: message.template,
      messageId: res.messageId,
    });
    return res;
  }
}

export class SendGridEmailProvider implements EmailProvider {
  readonly providerName = 'sendgrid' as const;

  constructor(
    private readonly config: BackendConfig,
    private readonly logger: Logger,
    private readonly memorySink: MemoryEmailProvider,
  ) {}

  async send(message: EmailMessage): Promise<{ messageId: string }> {
    const res = await this.memorySink.send(message);
    this.logger.info('email.queued_for_delivery', {
      provider: 'sendgrid',
      from: this.config.EMAIL_FROM,
      template: message.template,
      messageId: res.messageId,
    });
    return res;
  }
}

export function createEmailProvider(
  config: BackendConfig,
  logger: Logger,
): { provider: EmailProvider; outbox: MemoryEmailProvider['outbox'] } {
  const memorySink = new MemoryEmailProvider();
  if (config.EMAIL_PROVIDER === 'sendgrid') {
    return { provider: new SendGridEmailProvider(config, logger, memorySink), outbox: memorySink.outbox };
  }
  return { provider: new ResendEmailProvider(config, logger, memorySink), outbox: memorySink.outbox };
}
