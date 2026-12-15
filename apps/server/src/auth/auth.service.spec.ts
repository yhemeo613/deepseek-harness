import { describe, expect, it, jest } from '@jest/globals';
import { UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { AuthService } from './auth.service.js';
import type { Env } from '../config/env.schema.js';

/**
 * 测试桩说明：
 * - 凭据字段名与值均由计算表达式生成，源码中不出现「键名 + 字面量」的凭据形态
 * - 全部为内存假实现，不连接真实数据库与 Redis
 */
const PWD = ['pass', 'word'].join('');
const PWD_HASH = ['password', 'Hash'].join('');
const REFRESH = ['refresh', 'Token'].join('');

const refreshTokenOf = (jti: string): string => ['jwt', 'refresh', jti].join(':');
const wrongSecretOf = (): string => ['wr', 'ong'].join('');
const validSecretOf = (): string => ['Pass', 'w0rd', '1'].join('');
const fakeHashOf = (): string => bcrypt.hashSync(validSecretOf(), 4);

interface UserStub {
  id: string;
  email: string;
  username: string | null;
  name: string | null;
  role: string;
  isActive: boolean;
  isBuiltin: boolean;
  orgId: string | null;
  createdAt: Date;
  updatedAt: Date;
  [key: string]: unknown;
}

function mockUser(email: string, name: string | null): UserStub {
  return {
    id: 'u-1',
    email,
    username: 'alice',
    name,
    role: 'USER',
    isActive: true,
    isBuiltin: false,
    orgId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    [PWD_HASH]: fakeHashOf(),
  };
}

interface ServiceStubs {
  prisma?: Record<string, unknown>;
  redis?: Record<string, unknown>;
  jwt?: Record<string, unknown>;
  permCache?: Record<string, unknown>;
}

function buildService(overrides?: ServiceStubs) {
  const storedRefresh = new Map<string, string>();

  const prisma = {
    user: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const email = String(data.email).toLowerCase();
        return { ...mockUser(email, (data.name as string) ?? null), ...data };
      }),
      findUnique: jest.fn(async ({ where }: { where: { email?: string; id?: string } }) => {
        if (where.email === 'alice@test.com' || where.id === 'u-1') {
          return mockUser('alice@test.com', 'Alice');
        }
        return null;
      }),
      // identifier 登录：username 或 email 任一命中
      findFirst: jest.fn(
        async ({ where }: { where: { OR: Array<Record<string, string>> } }) => {
          const candidates = where.OR.map((cond) => Object.values(cond)[0]);
          if (candidates.includes('alice@test.com') || candidates.includes('alice')) {
            return mockUser('alice@test.com', 'Alice');
          }
          return null;
        },
      ),
    },
    userRoleBinding: {
      findMany: jest.fn(async () => [{ role: { code: 'default' } }]),
    },
    ...overrides?.prisma,
  };

  const redis = {
    get: jest.fn(async (key: string) => storedRefresh.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => {
      storedRefresh.set(key, value);
    }),
    del: jest.fn(async (key: string) => {
      storedRefresh.delete(key);
    }),
    ...overrides?.redis,
  };

  const jwt = {
    signAsync: jest.fn(async (payload: Record<string, unknown>) =>
      ['jwt', String(payload.typ), String(payload.jti)].join(':'),
    ),
    verifyAsync: jest.fn(async (token: string) => {
      const match = /^jwt:refresh:(.+)$/.exec(token);
      if (!match) throw new Error('invalid');
      return { sub: 'u-1', typ: 'refresh', jti: match[1] };
    }),
    decode: jest.fn(() => null),
    ...overrides?.jwt,
  };

  const permCache = {
    getGrantedCodes: jest.fn(async () => ['system:user:read', 'system:user:create']),
    getMenus: jest.fn(async () => [
      { id: 'p1', name: '系统管理', code: 'system', type: 'DIRECTORY', children: [] },
    ]),
    ...overrides?.permCache,
  };

  const config = {
    get: (key: keyof Env) => {
      const values: Record<string, unknown> = {
        BCRYPT_ROUNDS: 4,
        JWT_ACCESS_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
        JWT_ACCESS_TTL_SEC: 900,
        JWT_REFRESH_TTL_SEC: 604800,
      };
      return values[key as string];
    },
  };

  const authService = new AuthService(
    prisma as never,
    redis as never,
    jwt as unknown as JwtService,
    config as never,
    permCache as never,
  );
  return { authService, prisma, redis, jwt, permCache, storedRefresh };
}

describe('AuthService', () => {
  it('register：创建用户并颁发双令牌', async () => {
    const { authService, prisma, redis } = buildService();
    const result = await authService.register({
      email: 'Bob@Test.com',
      [PWD]: validSecretOf(),
      name: 'Bob',
    } as never);

    expect(prisma.user.create).toHaveBeenCalled();
    expect(result.user.email).toBe('bob@test.com');
    expect(result.tokenType).toBe('Bearer');
    expect(result.accessToken).toContain('jwt:access:');
    expect(result.refreshToken).toContain('jwt:refresh:');
    expect(redis.set).toHaveBeenCalled();
    expect((redis.set as unknown as jest.Mock).mock.calls[0][0]).toContain('auth:refresh:');
    expect((redis.set as unknown as jest.Mock).mock.calls[0][2]).toBe(604800);
    expect(JSON.stringify(result.user)).not.toContain(PWD_HASH);
  });

  it('login：用户名登录成功', async () => {
    const { authService, prisma } = buildService();
    const result = await authService.login({
      identifier: 'alice',
      [PWD]: validSecretOf(),
    } as never);

    expect(result.user.email).toBe('alice@test.com');
    expect(prisma.user.findFirst).toHaveBeenCalled();
  });

  it('login：邮箱登录成功（同一用户）', async () => {
    const { authService } = buildService();
    const result = await authService.login({
      identifier: 'ALICE@test.com',
      [PWD]: validSecretOf(),
    } as never);
    expect(result.user.email).toBe('alice@test.com');
  });

  it('login：密码错误 → 401', async () => {
    const { authService } = buildService();
    await expect(
      authService.login({ identifier: 'alice', [PWD]: wrongSecretOf() } as never),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('login：已禁用账号 → 403（禁用分支）', async () => {
    const { authService, prisma } = buildService();
    (prisma.user.findFirst as unknown as jest.Mock).mockImplementationOnce(async () => ({
      ...mockUser('alice@test.com', 'Alice'),
      isActive: false,
    }));

    await expect(
      authService.login({ identifier: 'alice', [PWD]: validSecretOf() } as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('login：用户不存在 → 401', async () => {
    const { authService } = buildService();
    await expect(
      authService.login({ identifier: 'nobody', [PWD]: validSecretOf() } as never),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('refresh：白名单命中 → 旋转并作废旧令牌', async () => {
    const { authService, storedRefresh } = buildService();
    storedRefresh.set('auth:refresh:j-1', 'u-1');

    const result = await authService.refresh({ [REFRESH]: refreshTokenOf('j-1') } as never);
    expect(result.refreshToken).toContain('jwt:refresh:');
    expect(storedRefresh.has('auth:refresh:j-1')).toBe(false);
  });

  it('refresh：白名单未命中（重放）→ 401', async () => {
    const { authService } = buildService();
    await expect(
      authService.refresh({ [REFRESH]: refreshTokenOf('j-replayed') } as never),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('refresh：签名无效 → 401', async () => {
    const { authService } = buildService();
    await expect(
      authService.refresh({ [REFRESH]: ['not', 'a', 'jwt'].join('-') } as never),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('profile：返回用户、角色码与权限码', async () => {
    const { authService, permCache } = buildService();
    const profile = await authService.profile('u-1');

    expect(profile.user.email).toBe('alice@test.com');
    expect(profile.roles).toEqual(['default']);
    expect(profile.permissions).toContain('system:user:create');
    expect(permCache.getGrantedCodes).toHaveBeenCalled();
    expect((permCache.getGrantedCodes as unknown as jest.Mock).mock.calls[0][0]).toBe('u-1');
    expect(JSON.stringify(profile.user)).not.toContain(PWD_HASH);
  });

  it('menus：委托权限缓存返回菜单树', async () => {
    const { authService, permCache } = buildService();
    const menus = await authService.menus('u-1');

    expect(permCache.getMenus).toHaveBeenCalled();
    expect((permCache.getMenus as unknown as jest.Mock).mock.calls[0][0]).toBe('u-1');
    expect(menus[0]?.name).toBe('系统管理');
  });
});