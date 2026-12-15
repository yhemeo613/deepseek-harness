import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { RedisService } from '../../redis/redis.service.js';
import type { Env } from '../../config/env.schema.js';
import type { AccessTokenPayload } from '../../auth/auth.types.js';

/**
 * 全局 JWT 认证守卫（APP_GUARD 注册）：
 * - 默认所有路由需要认证，@Public() 显式跳过
 * - 验签 + 类型校验 + Redis 黑名单检查（登出立即失效）
 * - 通过后将 AuthUser 写入 req.user
 */
@Injectable()
export class JwtAuthGuard {
  constructor(
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService<Env, true>,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: import('@nestjs/common').ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const token = this.extractBearerToken(request);
    if (!token) {
      throw new UnauthorizedException('缺少 Bearer 访问令牌');
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: this.configService.get('JWT_ACCESS_SECRET', { infer: true }),
      });
    } catch {
      throw new UnauthorizedException('访问令牌无效或已过期');
    }

    if (payload.typ !== 'access') {
      throw new UnauthorizedException('令牌类型错误');
    }

    if (payload.jti) {
      const blacklisted = await this.redisService.exists(`auth:blacklist:${payload.jti}`);
      if (blacklisted) {
        throw new UnauthorizedException('访问令牌已注销');
      }
    }

    request.user = { id: payload.sub, email: payload.email, role: payload.role };
    return true;
  }

  private extractBearerToken(request: { headers?: Record<string, string | undefined> }): string | null {
    const authorization = request.headers?.['authorization'];
    if (!authorization) return null;
    const [scheme, token] = authorization.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
    return token;
  }
}
