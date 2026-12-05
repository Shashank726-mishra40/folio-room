import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { LibraryService } from './service.js';

export class LibraryController {
  constructor(private readonly service: LibraryService) {}

  getLibrary = (req: Request, res: Response): void => {
    sendData(res, 200, this.service.getLibrary(req.authUser!.id));
  };

  readPage = (req: Request, res: Response): void => {
    const { bookId, n } = req.validated!.params as { bookId: string; n: number };
    const page = this.service.readBookPage(req.authUser!.id, req.authUser!.name, bookId, n);
    sendData(res, 200, { page });
  };

  listRentals = (req: Request, res: Response): void => {
    sendData(res, 200, { rentals: this.service.listRentals(req.authUser!.id) });
  };

  checkRentalAccess = (req: Request, res: Response): void => {
    const { id } = req.validated!.params as { id: string };
    sendData(res, 200, this.service.checkRentalAccess(req.authUser!.id, id));
  };
}
