import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { WebhooksService } from './service.js';

export class WebhooksController {
  constructor(private readonly service: WebhooksService) {}

  razorpay = async (req: Request, res: Response): Promise<void> => {
    const sig = req.header('x-razorpay-signature');
    const result = await this.service.handleIncomingWebhook('razorpay', req.rawBody, sig);
    sendData(res, 200, result);
  };

  stripe = async (req: Request, res: Response): Promise<void> => {
    const sig = req.header('stripe-signature');
    const result = await this.service.handleIncomingWebhook('stripe', req.rawBody, sig);
    sendData(res, 200, result);
  };
}
