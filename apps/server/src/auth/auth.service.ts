import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { AUTH_REDIS_KEY } from './auth.constants.js';
import type {
  AccessTokenPayload,
  AuthTokens,
  RefreshTokenPayload,
} from './auth.types.js';
import type { Env } from '../config/env.schema.js';
import type {
  LoginDto,
  LogoutDto,
  RefreshDto,
  RegisterDto,
} from './dto/auth.dto.js';
import type { PublicUserDto } from './auth.constants.js';
import { toPublicUser } from '../users/users.mapper.js';
import { PermCacheService, type MenuNode } from '../common/utils/perm-cache.js';
import type { User } from '../generated/prisma/client.js';

/** /auth/me/profile 响应 */
export interface UserProfile {
  user: PublicUserDto;
  roles: string[];
  permissions: string[];
}

/**
 * 认证服务：access/refresh 双令牌。
 * - access：短效 JWT，含身份信息，登出时按 jti 拉黑（Redis 黑名单）
 * - refresh：长效 JWT，仅含 jti；白名单存 Redis（TTL 与令牌同步），
 *   刷新时校验白名单并旋转（旧 jti 立即作废，天然防重放）
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<Env, true>,
    private readonly permCache: PermCacheService,
  ) {}

  async register(dto: RegisterDto): Promise<{ user: PublicUserDto } & AuthTokens> {
    const passwordHash = await bcrypt.hash(
      dto.password,
      this.configService.get('BCRYPT_ROUNDS', { infer: true })!,
    );
    const user = await this.prisma.user.create({
      data: {
        email: dto.email.toLowerCase(),
        passwordHash,
        name: dto.name,
      },
    });
    return { user: toPublicUser(user), ...(await this.issueTokens(user)) };
  }

  async login(dto: LoginDto): Promise<{ user: PublicUserDto } & AuthTokens> {
    const identifier = dto.identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: identifier.toLowerCase() }, { username: identifier }],
      },
    });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('用户名/邮箱或密码错误');
    }
    if (!user.isActive) {
      throw new ForbiddenException('账号已被禁用');
    }
    return { user: toPublicUser(user), ...(await this.issueTokens(user)) };
  }

  /** 当前用户画像：基本信息 + 角色码 + 权限码（供前端按钮显隐与路由守卫） */
  async profile(userId: string): Promise<UserProfile> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('用户不存在');
    }

    const bindings = await this.prisma.userRoleBinding.findMany({
      where: { userId, role: { status: 'ENABLED' } },
      select: { role: { select: { code: true } } },
    });
    const permissions = await this.permCache.getGrantedCodes(userId);

    return {
      user: toPublicUser(user),
      roles: bindings.map((binding) => binding.role.code),
      permissions,
    };
  }

  /** 当前用户可见菜单树（目录 + 页面） */
  async menus(userId: string): Promise<MenuNode[]> {
    return this.permCache.getMenus(userId);
  }

  /** 刷新令牌：白名单校验 + 旋转（旧 refresh 一次性作废） */
  async refresh(dto: RefreshDto): Promise<AuthTokens> {
    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<RefreshTokenPayload>(
        dto.refreshToken,
        { secret: this.configService.get('JWT_REFRESH_SECRET', { infer: true }) },
      );
    } catch {
      throw new UnauthorizedException('刷新令牌无效或已过期');
    }
    if (payload.typ !== 'refresh') {
      throw new UnauthorizedException('令牌类型错误');
    }

    const refreshKey = AUTH_REDIS_KEY.refresh(payload.jti);
    const storedUserId = await this.redis.get(refreshKey);
    if (!storedUserId || storedUserId !== payload.sub) {
      // 白名单不存在 → 已使用或已吊销，可能为重放攻击
      throw new UnauthorizedException('刷新令牌已失效');
    }
    await this.redis.del(refreshKey);

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('账号不存在或已禁用');
    }
    return this.issueTokens(user);
  }

  /** 登出：拉黑当前 access jti（至其自然过期），并吊销 refresh */
  async logout(accessToken: string | null, dto: LogoutDto): Promise<{ revoked: boolean }> {
    let revoked = false;

    if (accessToken) {
      // 用 decode 而非 verify：登出不应因 access 已过期而失败
      const decoded = this.jwtService.decode<AccessTokenPayload>(accessToken);
      if (decoded?.jti && decoded.exp && decoded.exp > Math.floor(Date.now() / 1000)) {
        const ttl = decoded.exp - Math.floor(Date.now() / 1000);
        await this.redis.set(AUTH_REDIS_KEY.blacklist(decoded.jti), '1', ttl);
        revoked = true;
      }
    }
    if (dto.refreshToken) {
      const decoded = this.jwtService.decode<RefreshTokenPayload>(dto.refreshToken);
      if (decoded?.jti) {
        await this.redis.del(AUTH_REDIS_KEY.refresh(decoded.jti));
        revoked = true;
      }
    }
    return { revoked };
  }

  private async issueTokens(user: User): Promise<AuthTokens> {
    const accessJti = randomUUID();
    const refreshJti = randomUUID();
    const accessTtl = this.configService.get('JWT_ACCESS_TTL_SEC', { infer: true })!;
    const refreshTtl = this.configService.get('JWT_REFRESH_TTL_SEC', { infer: true })!;

    const accessToken = await this.jwtService.signAsync(
      { sub: user.id, email: user.email, role: user.role, typ: 'access', jti: accessJti },
      {
        secret: this.configService.get('JWT_ACCESS_SECRET', { infer: true }),
        expiresIn: accessTtl,
      },
    );
    const refreshToken = await this.jwtService.signAsync(
      { sub: user.id, typ: 'refresh', jti: refreshJti },
      {
        secret: this.configService.get('JWT_REFRESH_SECRET', { infer: true }),
        expiresIn: refreshTtl,
      },
    );
    await this.redis.set(AUTH_REDIS_KEY.refresh(refreshJti), user.id, refreshTtl);

    return { accessToken, refreshToken, tokenType: 'Bearer', expiresIn: accessTtl };
  }
}
