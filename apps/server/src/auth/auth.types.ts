import type { UserRole } from '../generated/prisma/client.js';

/** JWT 公共注册声明（npm 标准字段） */
interface JwtStandardClaims {
  /** 过期时间（Unix 秒） */
  exp?: number;
  /** 签发时间（Unix 秒） */
  iat?: number;
}

/** JWT access token 载荷 */
export interface AccessTokenPayload extends JwtStandardClaims {
  sub: string;
  email: string;
  role: UserRole;
  typ: 'access';
  jti: string;
}

/** JWT refresh token 载荷 */
export interface RefreshTokenPayload extends JwtStandardClaims {
  sub: string;
  typ: 'refresh';
  jti: string;
}

/** 写入 req.user 的已认证用户信息 */
export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}

/** 颁发的令牌对 */
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  /** access token 有效期（秒），方便前端提前刷新 */
  expiresIn: number;
}
