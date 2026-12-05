import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { AuthorsService } from './service.js';

export class AuthorsController {
  constructor(private readonly service: AuthorsService) {}

  getPublic = (req: Request, res: Response): void => {
    const { id } = req.validated!.params as { id: string };
    sendData(res, 200, this.service.getPublicAuthor(id));
  };

  getMine = (req: Request, res: Response): void => {
    sendData(res, 200, { author: this.service.getMyAuthorProfile(req.authUser!.id) });
  };

  create = (req: Request, res: Response): void => {
    const body = req.validated!.body as {
      displayName: string;
      bio: string;
      avatarUrl?: string | null;
      payoutDetails?: Record<string, string>;
    };
    const author = this.service.createProfile(req.authUser!.id, body);
    sendData(res, 201, { author });
  };

  update = (req: Request, res: Response): void => {
    const body = req.validated!.body as {
      displayName?: string;
      bio?: string;
      avatarUrl?: string | null;
      payoutDetails?: Record<string, string>;
    };
    const author = this.service.updateProfile(req.authUser!.id, body);
    sendData(res, 200, { author });
  };
}
