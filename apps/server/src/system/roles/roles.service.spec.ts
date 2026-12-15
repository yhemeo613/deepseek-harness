import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { RolesService } from './roles.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { PermCacheService } from '../../common/utils/perm-cache.js';

const builtinRole = {
  id: 'r1',
  code: 'super_admin',
  name: '超级管理员',
  dataScope: 'ALL',
  isBuiltin: true,
  status: 'ENABLED',
  remark: null,
};

const customRole = {
  id: 'r2',
  code: 'auditor',
  name: '审计员',
  dataScope: 'SELF',
  isBuiltin: false,
  status: 'ENABLED',
  remark: null,
};

function buildService(overrides?: {
  role?: typeof builtinRole | typeof customRole | null;
  userCount?: number;
  permissionCount?: number;
  permissionFound?: number;
  userFound?: number;
}) {
  const role = overrides?.role === undefined ? customRole : overrides.role;

  const prisma = {
    role: {
      findUnique: jest.fn(async () => {
        if (!role) return null;
        return {
          ...role,
          permissions: [],
          _count: { users: overrides?.userCount ?? 0 },
        };
      }),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }: { data: object }) => ({ id: 'new', ...data })),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: object }) => ({
        id: where.id,
        ...data,
      })),
      delete: jest.fn(async () => undefined),
    },
    permission: {
      count: jest.fn(async () => overrides?.permissionFound ?? 0),
    },
    user: {
      count: jest.fn(async () => overrides?.userFound ?? 0),
    },
    rolePermissionBinding: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    userRoleBinding: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops as Promise<never>[])),
  };

  const permCache = {
    bumpVersion: jest.fn(async () => 1),
  } as unknown as PermCacheService;

  return {
    service: new RolesService(prisma as unknown as PrismaService, permCache),
    prisma,
    permCache,
  };
}

describe('RolesService', () => {
  it('内置角色：改编码 → 409', async () => {
    const { service } = buildService({ role: builtinRole });
    await expect(service.update('r1', { code: 'other_code' })).rejects.toThrow(ConflictException);
  });

  it('内置角色：改名称 → 409', async () => {
    const { service } = buildService({ role: builtinRole });
    await expect(service.update('r1', { name: '改名' })).rejects.toThrow(ConflictException);
  });

  it('内置角色：改数据范围 → 允许，并触发权限版本失效', async () => {
    const { service, permCache } = buildService({ role: builtinRole });
    await service.update('r1', { dataScope: 'ORG_ONLY' });
    expect(permCache.bumpVersion).toHaveBeenCalled();
  });

  it('内置角色：删除 → 409', async () => {
    const { service } = buildService({ role: builtinRole });
    await expect(service.remove('r1')).rejects.toThrow(ConflictException);
  });

  it('普通角色仍有成员：删除 → 409', async () => {
    const { service } = buildService({ role: customRole, userCount: 3 });
    await expect(service.remove('r2')).rejects.toThrow(ConflictException);
  });

  it('普通角色无成员：删除成功（逻辑删除）并失效缓存', async () => {
    const { service, permCache, prisma } = buildService({ role: customRole, userCount: 0 });
    const result = await service.remove('r2');
    expect(result).toEqual({ id: 'r2' });
    expect(prisma.role.update).toHaveBeenCalled();
    expect(prisma.role.delete).not.toHaveBeenCalled();
    expect(permCache.bumpVersion).toHaveBeenCalled();
  });

  it('授权：包含无效权限 ID → 400', async () => {
    const { service } = buildService({ role: customRole, permissionFound: 1 });
    await expect(
      service.assignPermissions('r2', { permissionIds: ['p1', 'p2'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('授权：全量替换并失效缓存', async () => {
    const { service, prisma, permCache } = buildService({
      role: customRole,
      permissionFound: 2,
    });
    const result = await service.assignPermissions('r2', {
      permissionIds: ['p1', 'p2', 'p1'],
    });

    expect(result.permissionIds).toEqual(['p1', 'p2']);
    expect(prisma.rolePermissionBinding.deleteMany).toHaveBeenCalled();
    expect(prisma.rolePermissionBinding.createMany).toHaveBeenCalled();
    expect(permCache.bumpVersion).toHaveBeenCalled();
  });

  it('分配成员：包含无效用户 ID → 400', async () => {
    const { service } = buildService({ role: customRole, userFound: 1 });
    await expect(
      service.assignUsers('r2', { userIds: ['u1', 'u2'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('分配成员：全量替换并失效缓存', async () => {
    const { service, prisma, permCache } = buildService({ role: customRole, userFound: 2 });
    const result = await service.assignUsers('r2', { userIds: ['u1', 'u2'] });

    expect(result.userIds).toEqual(['u1', 'u2']);
    expect(prisma.userRoleBinding.deleteMany).toHaveBeenCalled();
    expect(permCache.bumpVersion).toHaveBeenCalled();
  });
});