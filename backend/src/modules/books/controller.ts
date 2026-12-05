import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { BooksService } from './service.js';
import type { BookFileKind, BookFormatType } from './types.js';

export class BooksController {
  constructor(private readonly service: BooksService) {}

  listMine = (req: Request, res: Response): void => {
    const books = this.service.listMyBooks(req.authUser!.id);
    sendData(res, 200, { books });
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const body = req.validated!.body as any;
    const data = await this.service.createBook(req.authUser!.id, body);
    sendData(res, 201, data);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as any;
    const data = await this.service.updateBook(
      req.authUser!.id,
      req.authUser!.role === 'admin',
      id,
      body,
    );
    sendData(res, 200, data);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const data = await this.service.deleteDraftBook(
      req.authUser!.id,
      req.authUser!.role === 'admin',
      id,
    );
    sendData(res, 200, data);
  };

  submit = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const data = await this.service.submitBook(
      req.authUser!.id,
      req.authUser!.role === 'admin',
      id,
    );
    sendData(res, 200, data);
  };

  updateFormats = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as {
      formats: Array<{
        type: BookFormatType;
        pricePaise: number;
        currency: 'INR' | 'USD' | 'EUR';
        stock: number | null;
        isActive: boolean;
      }>;
    };
    const data = await this.service.updateFormats(
      req.authUser!.id,
      req.authUser!.role === 'admin',
      id,
      body.formats,
    );
    sendData(res, 200, data);
  };

  createUploadUrl = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as { kind: BookFileKind; mimeType: string; sizeBytes: number };
    const data = await this.service.createUploadUrl(
      req.authUser!.id,
      req.authUser!.role === 'admin',
      id,
      body,
    );
    sendData(res, 201, data);
  };

  completeUpload = async (req: Request, res: Response): Promise<void> => {
    const { id, fileId } = req.validated!.params as { id: string; fileId: string };
    const body = req.validated!.body as { sha256: string; sizeBytes: number };
    const data = await this.service.completeUpload(
      req.authUser!.id,
      req.authUser!.role === 'admin',
      id,
      fileId,
      body,
    );
    sendData(res, 200, data);
  };

  updateSamples = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated!.params as { id: string };
    const body = req.validated!.body as {
      pages: Array<{ pageNumber: number; heading?: string | null; bodyText: string }>;
    };
    const data = await this.service.updateSamples(
      req.authUser!.id,
      req.authUser!.role === 'admin',
      id,
      body.pages,
    );
    sendData(res, 200, data);
  };
}
