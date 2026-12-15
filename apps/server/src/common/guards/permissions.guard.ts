import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMS_KEY, type RequirePermsMeta } from '../decorators/require-perms.decorator.js';
import { PermCacheService } from '../utils/perm-cache.js';
import type { AuthUser } from '../../auth/auth.types.js';

/**
 * 接口级权限守卫（APP_GUARD，位于 JwtAuthGuard 之后）：
 * - 未标注 @RequirePerms 的路由放行（仅需登录）
 * - super_admin 短路放行（不读取权限码）
 * - 其余用户按 AND / OR 语义比对 Redis 缓存的权限码
 *
 * 前端按钮显隐只是体验优化，真正的边界在这里。
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permCache: PermCacheService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.getAllAndOverride<RequirePermsMeta | undefined>(PERMS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!meta || meta.perms.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    const user = request.user;
    if (!user) {
      throw new UnauthorizedException('未认证');
    }

    if (await this.permCache.isSuperAdmin(user.id)) {
      return true;
    }

    const granted = await this.permCache.getGrantedCodes(user.id);
    const grantedSet = new Set(granted);
    const matched =
      meta.mode === 'OR'
        ? meta.perms.some((perm) => grantedSet.has(perm))
        : meta.perms.every((perm) => grantedSet.has(perm));

    if (!matched) {
      throw new ForbiddenException(`权限不足：需要 ${meta.perms.join(', ')}`);
    }
    return true;
  }
}