import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { DownloadsService } from './service.js';

export class DownloadsController {
  constructor(private readonly service: DownloadsService) {}

  createDownloadLink = async (req: Request, res: Response): Promise<void> => {
    const { bookId } = req.validated!.params as { bookId: string };
    const result = await this.service.requestEbookDownload(req.authUser!.id, bookId);
    sendData(res, 200, result);
  };
}
