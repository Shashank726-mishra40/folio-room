import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { OrdersService } from './service.js';

export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  checkout = async (req: Request, res: Response): Promise<void> => {
    const idempotencyKey = (req.validated!.headers as Record<string, string>)['idempotency-key']!;
    const body = req.validated!.body as any;
    const result = await this.service.checkout(req.authUser!.id, idempotencyKey, body);
    sendData(res, 201, result);
  };

  list = (req: Request, res: Response): void => {
    const query = req.validated!.query as { cursor?: string; limit: number };
    const result = this.service.listMyOrders(req.authUser!.id, query.limit, query.cursor);
    sendData(res, 200, result);
  };

  getOne = (req: Request, res: Response): void => {
    const { id } = req.validated!.params as { id: string };
    const result = this.service.getMyOrder(req.authUser!.id, id);
    sendData(res, 200, result);
  };

  invoice = (req: Request, res: Response): void => {
    const { id } = req.validated!.params as { id: string };
    const { filename, pdfBuffer } = this.service.generateInvoicePdf(req.authUser!.id, id);
    res.status(200);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  };
}
