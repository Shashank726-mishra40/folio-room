import type { Request, Response } from 'express';
import { sendData } from '../../core/envelope.js';
import type { CartService } from './service.js';

export class CartController {
  constructor(private readonly service: CartService) {}

  private owner(req: Request) {
    return {
      userId: req.authUser?.id,
      guestToken: req.header('x-cart-token'),
    };
  }

  getCart = (req: Request, res: Response): void => {
    const owner = this.owner(req);
    const cart = this.service.getCart(owner.userId, owner.guestToken);
    sendData(res, 200, { cart });
  };

  addItem = (req: Request, res: Response): void => {
    const body = req.validated!.body as any;
    const cart = this.service.addItem(this.owner(req), body);
    sendData(res, 201, { cart });
  };

  updateItem = (req: Request, res: Response): void => {
    const { id } = req.validated!.params as { id: string };
    const { quantity } = req.validated!.body as { quantity: number };
    const cart = this.service.updateItem(this.owner(req), id, quantity);
    sendData(res, 200, { cart });
  };

  removeItem = (req: Request, res: Response): void => {
    const { id } = req.validated!.params as { id: string };
    const cart = this.service.removeItem(this.owner(req), id);
    sendData(res, 200, { cart });
  };

  applyCoupon = (req: Request, res: Response): void => {
    const { code } = req.validated!.body as { code: string };
    const cart = this.service.applyCoupon(this.owner(req), code);
    sendData(res, 200, { cart });
  };

  removeCoupon = (req: Request, res: Response): void => {
    const cart = this.service.removeCoupon(this.owner(req));
    sendData(res, 200, { cart });
  };
}
