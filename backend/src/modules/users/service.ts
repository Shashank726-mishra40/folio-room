import { Errors } from '../../core/errors.js';
import { toPublicUser, UsersRepository } from './repository.js';
import type { PublicUserDto } from './types.js';

export class UsersService {
  constructor(private readonly repo: UsersRepository) {}

  getById(userId: string): PublicUserDto {
    const user = this.repo.findById(userId);
    if (!user) throw Errors.notFound('USER_NOT_FOUND', 'User not found');
    return toPublicUser(user);
  }

  updateProfile(userId: string, name: string): PublicUserDto {
    const user = this.repo.findById(userId);
    if (!user) throw Errors.notFound('USER_NOT_FOUND', 'User not found');
    return toPublicUser(this.repo.updateName(userId, name));
  }
}
