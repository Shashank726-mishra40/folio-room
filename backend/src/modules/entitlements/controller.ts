import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { EntitlementsService } from './service.js';

export class EntitlementsController {
  constructor(private readonly service: EntitlementsService) {}

  listMine = (req: Request, res: Response): void => {
    sendData(res, 200, { entitlements: this.service.listForUser(req.authUser!.id) });
  };
}
