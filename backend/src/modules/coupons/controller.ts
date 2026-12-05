import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { CouponsService } from './service.js';

export class CouponsController {
  constructor(private readonly service: CouponsService) {}

  list = (_req: Request, res: Response): void => {
    sendData(res, 200, { coupons: this.service.listCoupons() });
  };
}
