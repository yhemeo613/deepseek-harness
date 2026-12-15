import { Prisma } from '../generated/prisma/client.js';
import type { PublicUserDto } from '../auth/auth.constants.js';

/** prisma User → 对外 DTO（剔除 passwordHash） */
export function toPublicUser(user: Prisma.UserGetPayload<object>): PublicUserDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
