import type { PaymentGatewayName, PaymentGatewayRegistry } from '../../integrations/payments.js';
import type { PaymentsRepository } from './repository.js';

export class PaymentsService {
  constructor(
    private readonly repo: PaymentsRepository,
    private readonly gateways: PaymentGatewayRegistry,
  ) {}

  async createGatewayOrder(input: {
    gateway: PaymentGatewayName;
    orderId: string;
    orderNumber: string;
    amountPaise: number;
    currency: 'INR' | 'USD' | 'EUR';
    receiptEmail: string;
  }) {
    return this.gateways.get(input.gateway).createOrder(input);
  }

  async refundGatewayPayment(input: {
    gateway: PaymentGatewayName;
    gatewayPaymentId: string;
    amountPaise: number;
    reason?: string;
  }) {
    return this.gateways.get(input.gateway).refundPayment(input);
  }

  listFailedEvents() {
    return this.repo.listFailed();
  }
}
