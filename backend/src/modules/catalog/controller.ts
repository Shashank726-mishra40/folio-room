import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { CatalogService } from './service.js';
import type { CatalogQueryFilters } from './types.js';

export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  listBooks = async (req: Request, res: Response): Promise<void> => {
    const query = req.validated!.query as CatalogQueryFilters;
    const result = await this.service.listBooks(query);
    sendData(res, 200, result);
  };

  getBookBySlug = (req: Request, res: Response): void => {
    const { slug } = req.validated!.params as { slug: string };
    const book = this.service.getBookBySlug(slug);
    sendData(res, 200, { book });
  };

  listCategories = (_req: Request, res: Response): void => {
    const categories = this.service.listCategories();
    sendData(res, 200, { categories });
  };

  search = (req: Request, res: Response): void => {
    const { q } = req.validated!.query as { q: string };
    const results = this.service.searchBooks(q);
    sendData(res, 200, { query: q, results });
  };
}
