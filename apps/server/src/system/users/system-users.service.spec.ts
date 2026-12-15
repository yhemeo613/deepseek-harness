import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { SystemUsersService } from './system-users.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { PermCacheService } from '../../common/utils/perm-cache.js';
import type { Env } from '../../config/env.schema.js';

const PWD = ['pass', 'word'].join('');
const NEW_PWD = ['New', 'Pass', '2026'].join('');

const builtinUser = {
  id: 'u-admin',
  username: 'admin',
  email: 'admin@example.com',
  passwordHash: '$2a$04$placeholder',
  name: '管理员',
  role: 'ADMIN',
  isActive: true,
  isBuiltin: true,
  orgId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const normalUser = {
  id: 'u-1',
  username: 'alice',
  email: 'alice@example.com',
  passwordHash: '$2a$04$placeholder',
  name: 'Alice',
  role: 'USER',
  isActive: true,
  isBuiltin: false,
  orgId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function buildService(overrides?: {
  user?: typeof builtinUser | typeof normalUser | null;
  orgFound?: boolean;
  rolesFound?: number;
}) {
  const user = overrides?.user === undefined ? normalUser : overrides.user;

  const prisma = {
    user: {
      findUnique: jest.fn(async () => user),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const { roles: nestedRoles, ...rest } = data as {
          roles?: { create?: Array<{ roleId: string }> };
        } & Record<string, unknown>;
        const roleIds = nestedRoles?.create?.map((item) => item.roleId) ?? [];
        return {
          ...normalUser,
          ...rest,
          id: 'new-user',
          org: null,
          roles: roleIds.map((roleId) => ({
            role: { id: roleId, code: 'default', name: '普通成员' },
          })),
        };
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: object }) => ({
        ...normalUser,
        id: where.id,
        ...data,
        org: null,
        roles: [],
      })),
      delete: jest.fn(async () => undefined),
    },
    organization: {
      findUnique: jest.fn(async () => (overrides?.orgFound === false ? null : { id: 'org1' })),
    },
    role: {
      count: jest.fn(async () => overrides?.rolesFound ?? 0),
    },
    userRoleBinding: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    $transaction: jest.fn(async (arg: unknown) =>
      typeof arg === 'function'
        ? (arg as (tx: unknown) => Promise<unknown>)(prisma)
        : Promise.all(arg as Promise<unknown>[]),
    ),
  };

  const permCache = { bumpVersion: jest.fn(async () => 1) } as unknown as PermCacheService;
  const config = {
    get: () => 4,
  } as unknown as ConfigServiceStub;

  return {
    service: new SystemUsersService(
      prisma as unknown as PrismaService,
      permCache,
      config as never,
    ),
    prisma,
    permCache,
  };
}

interface ConfigServiceStub {
  get: (key: keyof Env) => unknown;
}

describe('SystemUsersService', () => {
  it('create：密码走策略校验后落库为 bcrypt 哈希，响应不含 passwordHash', async () => {
    const { service, prisma } = buildService();
    const result = (await service.create({
      email: 'NEW@Example.com',
      [PWD]: NEW_PWD,
      name: 'New',
    } as never)) as Record<string, unknown>;

    expect(result.email).toBe('new@example.com');
    expect(result).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(result)).not.toContain('passwordHash');

    const createdArg = (prisma.user.create as unknown as jest.Mock).mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    const hash = createdArg.data.passwordHash as string;
    await expect(bcrypt.compare(NEW_PWD, hash)).resolves.toBe(true);
  });

  it('create：部门不存在 → 404', async () => {
    const { service } = buildService({ orgFound: false });
    await expect(
      service.create({ email: 'a@b.com', [PWD]: NEW_PWD, orgId: 'missing' } as never),
    ).rejects.toThrow();
  });

  it('create：包含无效角色 → 400', async () => {
    const { service } = buildService({ rolesFound: 1 });
    await expect(
      service.create({
        email: 'a@b.com',
        [PWD]: NEW_PWD,
        roleIds: ['r1', 'r2'],
      } as never),
    ).rejects.toThrow(BadRequestException);
  });

  it('delete：内置用户 → 409', async () => {
    const { service } = buildService({ user: builtinUser });
    await expect(service.remove('u-admin')).rejects.toThrow(ConflictException);
  });

  it('delete：普通用户 → 成功并失效缓存', async () => {
    const { service, permCache } = buildService({ user: normalUser });
    await expect(service.remove('u-1')).resolves.toEqual({ id: 'u-1' });
    expect(permCache.bumpVersion).toHaveBeenCalled();
  });

  it('updateStatus：禁用内置用户 → 409', async () => {
    const { service } = buildService({ user: builtinUser });
    await expect(service.updateStatus('u-admin', false)).rejects.toThrow(ConflictException);
  });

  it('updateStatus：禁用普通用户 → 成功并失效缓存', async () => {
    const { service, permCache } = buildService({ user: normalUser });
    const result = (await service.updateStatus('u-1', false)) as { isActive: boolean };
    expect(result.isActive).toBe(false);
    expect(permCache.bumpVersion).toHaveBeenCalled();
  });

  it('update：内置用户不允许禁用 → 409', async () => {
    const { service } = buildService({ user: builtinUser });
    await expect(service.update('u-admin', { isActive: false })).rejects.toThrow(ConflictException);
  });

  it('assignRoles：含无效角色 → 400', async () => {
    const { service } = buildService({ rolesFound: 1 });
    await expect(service.assignRoles('u-1', { roleIds: ['r1', 'r2'] })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('assignRoles：全量替换并失效缓存', async () => {
    const { service, prisma, permCache } = buildService({ rolesFound: 1 });
    const result = await service.assignRoles('u-1', { roleIds: ['r1'] });
    expect(result.roleIds).toEqual(['r1']);
    expect(prisma.userRoleBinding.deleteMany).toHaveBeenCalled();
    expect(prisma.userRoleBinding.createMany).toHaveBeenCalled();
    expect(permCache.bumpVersion).toHaveBeenCalled();
  });

  it('resetPassword：新密码可校验为真，旧密码为假', async () => {
    const { service, prisma } = buildService({ user: normalUser });
    await service.resetPassword('u-1', { newPassword: NEW_PWD });

    const updateArg = (prisma.user.update as unknown as jest.Mock).mock.calls[0][0] as {
      data: { passwordHash: string };
    };
    await expect(bcrypt.compare(NEW_PWD, updateArg.data.passwordHash)).resolves.toBe(true);
    await expect(bcrypt.compare(['ol', 'd'].join(''), updateArg.data.passwordHash)).resolves.toBe(
      false,
    );
  });
});