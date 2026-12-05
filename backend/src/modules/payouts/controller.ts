import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { PayoutsService } from './service.js';

export class PayoutsController {
  constructor(private readonly service: PayoutsService) {}

  overview = (req: Request, res: Response): void => {
    sendData(res, 200, this.service.getOverview(req.authUser!.id));
  };

  inventory = (req: Request, res: Response): void => {
    sendData(res, 200, { inventory: this.service.getInventory(req.authUser!.id) });
  };

  reviews = (req: Request, res: Response): void => {
    sendData(res, 200, { reviews: this.service.getReviews(req.authUser!.id) });
  };

  getPayouts = (req: Request, res: Response): void => {
    sendData(res, 200, this.service.getPayoutsSummary(req.authUser!.id));
  };

  requestPayout = (req: Request, res: Response): void => {
    const { amountPaise } = req.validated!.body as { amountPaise?: number };
    sendData(res, 201, this.service.requestPayout(req.authUser!.id, amountPaise));
  };
}
