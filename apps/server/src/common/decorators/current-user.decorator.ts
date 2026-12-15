import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth.types.js';

/**
 * 从请求中取当前登录用户（JwtAuthGuard 已将 payload 写入 req.user）：
 *   @CurrentUser() user: AuthUser
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser | undefined => {
    return ctx.switchToHttp().getRequest().user as AuthUser | undefined;
  },
);
