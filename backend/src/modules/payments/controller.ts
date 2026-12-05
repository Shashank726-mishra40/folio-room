import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { PaymentsService } from './service.js';

export class PaymentsController {
  constructor(private readonly service: PaymentsService) {}

  listFailed = (_req: Request, res: Response): void => {
    sendData(res, 200, { events: this.service.listFailedEvents() });
  };
}
