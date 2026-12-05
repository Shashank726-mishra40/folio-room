import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { SamplesService } from './service.js';

export class SamplesController {
  constructor(private readonly service: SamplesService) {}

  getSamplePage = (req: Request, res: Response): void => {
    const { bookId, n } = req.validated!.params as { bookId: string; n: number };
    const sample = this.service.getSamplePage(bookId, n, req.authUser?.id);
    sendData(res, 200, { sample });
  };
}
