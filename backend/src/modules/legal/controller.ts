import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { LegalService } from './service.js';

export class LegalController {
  constructor(private readonly service: LegalService) {}

  getDocument = (req: Request, res: Response): void => {
    const { slug } = req.validated!.params as { slug: string };
    sendData(res, 200, { document: this.service.getDocument(slug) });
  };

  submitContact = async (req: Request, res: Response): Promise<void> => {
    const body = req.validated!.body as {
      name: string;
      email: string;
      subject: string;
      message: string;
    };
    const result = await this.service.submitContact(body);
    sendData(res, 202, result);
  };
}
