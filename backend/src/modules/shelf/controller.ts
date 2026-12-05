import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { ShelfService } from './service.js';

export class ShelfController {
  constructor(private readonly service: ShelfService) {}

  list = (req: Request, res: Response): void => {
    sendData(res, 200, { items: this.service.list(req.authUser!.id) });
  };

  add = (req: Request, res: Response): void => {
    const { bookId, preferredFormatId } = req.validated!.body as {
      bookId: string;
      preferredFormatId?: string | null;
    };
    const items = this.service.add(req.authUser!.id, bookId, preferredFormatId);
    sendData(res, 201, { items });
  };

  remove = (req: Request, res: Response): void => {
    const { bookId } = req.validated!.params as { bookId: string };
    const result = this.service.remove(req.authUser!.id, bookId);
    sendData(res, 200, result);
  };

  moveToCart = (req: Request, res: Response): void => {
    const { bookId } = req.validated!.params as { bookId: string };
    const result = this.service.moveToCart(req.authUser!.id, bookId);
    sendData(res, 200, result);
  };
}
