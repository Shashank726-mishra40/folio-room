import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { AdminService } from './service.js';

export class AdminController {
  constructor(private readonly service: AdminService) {}

  listBooks = (req: Request, res: Response): void => {
    const { status } = req.validated!.query as { status?: string };
    sendData(res, 200, { books: this.service.listBooks(status) });
  };

  approveBook = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as { curatorScore?: number; note?: string };
    const result = await this.service.approveBook(req.authUser!.id, id, req.ip || '127.0.0.1', body);
    sendData(res, 200, result);
  };

  rejectBook = (req: Request, res: Response): void => {
    const { id } = req.validated!.params as { id: string };
    const { reason } = req.validated!.body as { reason: string };
    const result = this.service.rejectBook(req.authUser!.id, id, req.ip || '127.0.0.1', reason);
    sendData(res, 200, result);
  };

  listOrders = (_req: Request, res: Response): void => {
    sendData(res, 200, { orders: this.service.listOrders() });
  };

  refundOrder = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as { amountPaise?: number; reason: string };
    const result = await this.service.refundOrder(req.authUser!.id, id, req.ip || '127.0.0.1', body);
    sendData(res, 200, result);
  };

  updateShipping = (req: Request, res: Response): void => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as { trackingNumber: string; carrier: string };
    const result = this.service.updateShipping(req.authUser!.id, id, req.ip || '127.0.0.1', body);
    sendData(res, 200, result);
  };

  createCoupon = (req: Request, res: Response): void => {
    const body = req.validated!.body as any;
    const result = this.service.createCoupon(req.authUser!.id, req.ip || '127.0.0.1', body);
    sendData(res, 201, result);
  };

  listRentals = (_req: Request, res: Response): void => {
    sendData(res, 200, { rentals: this.service.listRentals() });
  };

  refundRental = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as { prorate: boolean; reason: string };
    const result = await this.service.refundRental(req.authUser!.id, id, req.ip || '127.0.0.1', body);
    sendData(res, 200, result);
  };

  updateUser = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as {
      status?: 'active' | 'suspended';
      role?: 'reader' | 'author' | 'admin';
    };
    const result = await this.service.updateUser(req.authUser!.id, id, req.ip || '127.0.0.1', body);
    sendData(res, 200, result);
  };

  updateSetting = (req: Request, res: Response): void => {
    const { key, value } = req.validated!.body as { key: string; value: unknown };
    const result = this.service.updateSetting(req.authUser!.id, req.ip || '127.0.0.1', key, value);
    sendData(res, 200, result);
  };

  listFailedEvents = (_req: Request, res: Response): void => {
    sendData(res, 200, { events: this.service.listFailedPaymentEvents() });
  };

  retryFailedEvent = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const result = await this.service.retryFailedPaymentEvent(
      req.authUser!.id,
      id,
      req.ip || '127.0.0.1',
    );
    sendData(res, 200, result);
  };

  markPayoutPaid = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const { reference } = req.validated!.body as { reference: string };
    const result = await this.service.markPayoutPaid(
      req.authUser!.id,
      id,
      req.ip || '127.0.0.1',
      reference,
    );
    sendData(res, 200, result);
  };

  listAuditLogs = (_req: Request, res: Response): void => {
    sendData(res, 200, { logs: this.service.listAuditLogs() });
  };
}
