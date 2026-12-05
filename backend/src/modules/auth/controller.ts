import type { Request, Response } from 'express';
import type { BackendConfig } from '../../config/env.js';
import { sendData } from '../../core/envelope.js';
import { Errors } from '../../core/errors.js';
import {
  CSRF_COOKIE_NAME,
  issueCsrfCookie,
  REFRESH_COOKIE_NAME,
} from '../../middleware/csrf.js';
import type { AuthService } from './service.js';

export class AuthController {
  constructor(
    private readonly service: AuthService,
    private readonly config: BackendConfig,
    private readonly getAuthorSummary?: (userId: string) => unknown,
  ) {}

  private setSessionCookies(res: Response, refreshToken: string): string {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.NODE_ENV === 'production',
      path: '/api/v1/auth',
      maxAge: this.config.REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    });
    return issueCsrfCookie(res, this.config);
  }

  signup = async (req: Request, res: Response): Promise<void> => {
    const body = req.validated!.body as { name: string; email: string; password: string };
    const result = await this.service.signup(body);
    sendData(res, 201, result);
  };

  verifyEmail = async (req: Request, res: Response): Promise<void> => {
    const { token } = req.validated!.body as { token: string };
    const result = await this.service.verifyEmail(token);
    sendData(res, 200, result);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const body = req.validated!.body as { email: string; password: string };
    const result = await this.service.login({
      email: body.email,
      password: body.password,
      ip: req.ip || '127.0.0.1',
      userAgent: req.header('user-agent'),
      guestCartToken: req.header('x-cart-token'),
    });
    const csrfToken = this.setSessionCookies(res, result.refreshToken);
    sendData(res, 200, {
      accessToken: result.accessToken,
      csrfToken,
      user: result.user,
    });
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    const refreshToken = cookies[REFRESH_COOKIE_NAME];
    if (!refreshToken) {
      throw Errors.unauthorized('NO_REFRESH_COOKIE', 'Refresh token cookie is missing');
    }
    const result = await this.service.refresh({
      refreshToken,
      ip: req.ip || '127.0.0.1',
      userAgent: req.header('user-agent'),
    });
    const csrfToken = this.setSessionCookies(res, result.refreshToken);
    sendData(res, 200, {
      accessToken: result.accessToken,
      csrfToken,
      user: result.user,
    });
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    await this.service.logout(req.authUser!.sessionId);
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
    res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
    sendData(res, 200, { loggedOut: true });
  };

  forgotPassword = async (req: Request, res: Response): Promise<void> => {
    const { email } = req.validated!.body as { email: string };
    const result = await this.service.forgotPassword(email);
    sendData(res, 200, result);
  };

  resetPassword = async (req: Request, res: Response): Promise<void> => {
    const body = req.validated!.body as { token: string; newPassword: string };
    const result = await this.service.resetPassword(body);
    sendData(res, 200, result);
  };

  googleStart = async (_req: Request, res: Response): Promise<void> => {
    const data = await this.service.startGoogleOAuth();
    sendData(res, 200, data);
  };

  googleCallback = async (req: Request, res: Response): Promise<void> => {
    const query = req.validated!.query as { code: string; state: string };
    const result = await this.service.completeGoogleOAuth({
      code: query.code,
      state: query.state,
      ip: req.ip || '127.0.0.1',
      userAgent: req.header('user-agent'),
      guestCartToken: req.header('x-cart-token'),
    });
    const csrfToken = this.setSessionCookies(res, result.refreshToken);
    sendData(res, 200, {
      accessToken: result.accessToken,
      csrfToken,
      user: result.user,
    });
  };

  me = async (req: Request, res: Response): Promise<void> => {
    const author = this.getAuthorSummary ? this.getAuthorSummary(req.authUser!.id) : null;
    sendData(res, 200, {
      user: req.authUser,
      author,
    });
  };
}
