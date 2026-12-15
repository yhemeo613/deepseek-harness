import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * 标记路由跳过 JWT 认证（JwtAuthGuard 全局注册，默认全部需要认证）。
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
