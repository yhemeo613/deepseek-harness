import { SetMetadata } from '@nestjs/common';

export const PERMS_KEY = 'require_perms';

export interface RequirePermsMeta {
  perms: string[];
  mode: 'AND' | 'OR';
}

/**
 * 接口级权限声明，配合全局 PermissionsGuard 使用：
 *
 *   @RequirePerms('system:user:create')                  // 默认 AND
 *   @RequirePerms(['a:b:c', 'a:b:d'])                    // 全部命中
 *   @RequirePerms(['a:b:c', 'a:b:d'], { mode: 'OR' })    // 任一命中
 *
 * super_admin 由守卫短路放行；@Public() 路由不参与校验。
 */
export function RequirePerms(
  perms: string | string[],
  options: { mode?: 'AND' | 'OR' } = {},
): MethodDecorator & ClassDecorator {
  const meta: RequirePermsMeta = {
    perms: Array.isArray(perms) ? perms : [perms],
    mode: options.mode ?? 'AND',
  };
  return SetMetadata(PERMS_KEY, meta);
}