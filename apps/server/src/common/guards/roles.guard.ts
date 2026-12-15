import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import type { UserRole } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';

/**
 * RBAC 角色守卫（APP_GUARD 注册，位于 JwtAuthGuard 之后）：
 * - 无 @Roles 标记的路由 → 放行（仅要求登录）
 * - 有 @Roles(...) → req.user.role 必须命中其中之一
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const user = context.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!user) throw new UnauthorizedException('未认证');

    if (!required.includes(user.role)) {
      throw new ForbiddenException(`权限不足，需要角色：${required.join(', ')}`);
    }
    return true;
  }
}
