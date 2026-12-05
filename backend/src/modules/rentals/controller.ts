import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { PaymentGatewayName } from '../../integrations/payments.js';
import type { RentalsService } from './service.js';

export class RentalsController {
  constructor(private readonly service: RentalsService) {}

  getPublicOffer = (req: Request, res: Response): void => {
    const { bookId } = req.validated!.params as { bookId: string };
    sendData(res, 200, this.service.getPublicOffer(bookId));
  };

  startRental = async (req: Request, res: Response): Promise<void> => {
    const body = req.validated!.body as {
      bookId: string;
      planId: string;
      gateway: PaymentGatewayName;
    };
    const data = await this.service.startRental(req.authUser!.id, body);
    sendData(res, 201, data);
  };

  extendRental = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as { planId: string; gateway: PaymentGatewayName };
    const data = await this.service.extendRental(req.authUser!.id, id, body);
    sendData(res, 201, data);
  };

  cancelRental = (req: Request, res: Response): void => {
    const { id } = req.validated!.params as { id: string };
    sendData(res, 200, this.service.cancelPendingRental(req.authUser!.id, id));
  };

  upsertAuthorOffer = async (req: Request, res: Response): Promise<void> => {
    const { bookId } = req.validated!.params as { bookId: string };
    const body = req.validated!.body as {
      isActive: boolean;
      plans: Array<{ durationDays: number; pricePaise: number; currency: string; isActive: boolean }>;
    };
    const result = await this.service.upsertAuthorRentalOffer(
      req.authUser!.id,
      req.authUser!.role === 'admin',
      bookId,
      body,
    );
    sendData(res, 200, result);
  };

  listAuthorRentals = (req: Request, res: Response): void => {
    const query = req.validated!.query as { cursor?: string; limit: number };
    sendData(res, 200, this.service.listAuthorRentals(req.authUser!.id, query.limit, query.cursor));
  };
}
