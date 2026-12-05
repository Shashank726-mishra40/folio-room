import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { UsersService } from './service.js';

export class UsersController {
  constructor(private readonly service: UsersService) {}

  getMe = (req: Request, res: Response): void => {
    const profile = this.service.getById(req.authUser!.id);
    sendData(res, 200, { user: profile });
  };

  updateMe = (req: Request, res: Response): void => {
    const { name } = req.validated!.body as { name: string };
    const profile = this.service.updateProfile(req.authUser!.id, name);
    sendData(res, 200, { user: profile });
  };
}
