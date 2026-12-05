import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { ReviewsService } from './service.js';

export class ReviewsController {
  constructor(private readonly service: ReviewsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const { bookId } = req.validated!.params as { bookId: string };
    const summary = await this.service.getForBook(bookId);
    sendData(res, 200, summary);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const { bookId } = req.validated!.params as { bookId: string };
    const body = req.validated!.body as { rating: number; title: string; body: string };
    const created = await this.service.createReview(req.authUser!.id, bookId, body);
    sendData(res, 201, created);
  };
}
