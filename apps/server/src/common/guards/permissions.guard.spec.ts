import { describe, expect, it, jest } from '@jest/globals';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard.js';
import type { PermCacheService } from '../utils/perm-cache.js';

interface Options {
  meta?: { perms: string[]; mode: 'AND' | 'OR' } | undefined;
  user?: { id: string; email: string; role: string } | undefined;
  isSuper?: boolean;
  granted?: string[];
}

function setup(options: Options = {}) {
  const reflector = {
    getAllAndOverride: jest.fn(() => options.meta),
  } as unknown as Reflector;

  const permCache = {
    isSuperAdmin: jest.fn(async () => options.isSuper ?? false),
    getGrantedCodes: jest.fn(async () => options.granted ?? []),
  } as unknown as PermCacheService;

  const request = { user: options.user };
  const context = {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;

  const guard = new PermissionsGuard(reflector, permCache);
  return { guard, context, permCache, reflector };
}

describe('PermissionsGuard', () => {
  it('未标注 @RequirePerms → 放行，且不查询权限', async () => {
    const { guard, context, permCache } = setup({ user: { id: 'u1', email: 'a@b.c', role: 'USER' } });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(permCache.getGrantedCodes).not.toHaveBeenCalled();
  });

  it('AND 语义：缺少任一权限 → 403', async () => {
    const { guard, context } = setup({
      meta: { perms: ['system:user:create', 'system:user:delete'], mode: 'AND' },
      user: { id: 'u1', email: 'a@b.c', role: 'USER' },
      granted: ['system:user:create'],
    });
    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it('AND 语义：全部命中 → 放行', async () => {
    const { guard, context } = setup({
      meta: { perms: ['system:user:create', 'system:user:delete'], mode: 'AND' },
      user: { id: 'u1', email: 'a@b.c', role: 'USER' },
      granted: ['system:user:create', 'system:user:delete'],
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('OR 语义：任一命中 → 放行', async () => {
    const { guard, context } = setup({
      meta: { perms: ['system:user:create', 'system:user:delete'], mode: 'OR' },
      user: { id: 'u1', email: 'a@b.c', role: 'USER' },
      granted: ['system:user:delete'],
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('OR 语义：全不命中 → 403', async () => {
    const { guard, context } = setup({
      meta: { perms: ['system:user:create'], mode: 'OR' },
      user: { id: 'u1', email: 'a@b.c', role: 'USER' },
      granted: [],
    });
    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it('super_admin 短路放行，且不读取权限码', async () => {
    const { guard, context, permCache } = setup({
      meta: { perms: ['system:user:delete'], mode: 'AND' },
      user: { id: 'admin', email: 'admin@x.y', role: 'ADMIN' },
      isSuper: true,
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(permCache.getGrantedCodes).not.toHaveBeenCalled();
  });

  it('未认证（无 req.user）→ 401', async () => {
    const { guard, context } = setup({
      meta: { perms: ['system:user:create'], mode: 'AND' },
      user: undefined,
    });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });
});