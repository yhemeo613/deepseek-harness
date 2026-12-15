/** 认证相关的 Redis key 与公共映射 */

export const AUTH_REDIS_KEY = {
  /** refresh 令牌白名单：auth:refresh:<jti> → userId */
  refresh: (jti: string) => `auth:refresh:${jti}`,
  /** access 令牌黑名单：auth:blacklist:<jti> → '1' */
  blacklist: (jti: string) => `auth:blacklist:${jti}`,
} as const;

/** 对外暴露的用户字段（绝不泄漏 passwordHash） */
export interface PublicUserDto {
  id: string;
  email: string;
  name: string | null;
  role: 'USER' | 'ADMIN';
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
