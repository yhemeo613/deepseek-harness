import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { MenusService, buildPermissionTree } from './menus.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { PermCacheService } from '../../common/utils/perm-cache.js';

const node = (
  id: string,
  type: 'DIRECTORY' | 'MENU' | 'BUTTON' | 'API',
  parentId: string | null = null,
  sort = 0,
  code: string | null = null,
  icon: string | null = null,
) => ({
  id,
  parentId,
  type,
  name: `节点${id}`,
  code,
  path: null,
  component: null,
  icon,
  sort,
  visible: true,
  status: 'ENABLED' as const,
});

function buildService(rows: ReturnType<typeof node>[], childrenCount = 0) {
  const prisma = {
    permission: {
      findMany: jest.fn(async () => rows),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        rows.find((row) => row.id === where.id) ?? null,
      ),
      count: jest.fn(async () => childrenCount),
      create: jest.fn(async ({ data }: { data: object }) => ({ id: 'new', ...data })),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: object }) => ({
        id: where.id,
        ...data,
      })),
      delete: jest.fn(async () => undefined),
    },
  };
  const permCache = { bumpVersion: jest.fn(async () => 1) } as unknown as PermCacheService;
  return {
    service: new MenusService(prisma as unknown as PrismaService, permCache),
    prisma,
    permCache,
  };
}

describe('buildPermissionTree', () => {
  it('四类节点同树组装：目录 → 页面 → 按钮/接口', () => {
    const tree = buildPermissionTree([
      node('dir', 'DIRECTORY', null, 1),
      node('menu', 'MENU', 'dir', 1),
      node('btn', 'BUTTON', 'menu', 1, 'system:user:create'),
      node('api', 'API', 'menu', 2, 'system:user:read'),
    ]);

    expect(tree).toHaveLength(1);
    expect(tree[0].children[0].children.map((n) => n.type)).toEqual(['BUTTON', 'API']);
  });
});

describe('MenusService', () => {
  it('create：父节点不存在 → 404', async () => {
    const { service } = buildService([node('dir', 'DIRECTORY')]);
    await expect(
      service.create({
        type: 'MENU',
        name: '新页面',
        parentId: 'missing',
        sort: 0,
        visible: true,
        status: 'ENABLED',
      }),
    ).rejects.toThrow();
  });

  it('create：目录节点可无权限码，且成功后失效缓存', async () => {
    const { service, permCache } = buildService([]);
    const created = await service.create({
      type: 'DIRECTORY',
      name: '新目录',
      sort: 0,
      visible: true,
      status: 'ENABLED',
    });
    expect(created.id).toBe('new');
    expect(permCache.bumpVersion).toHaveBeenCalled();
  });

  it('create：子节点强制清空 icon（只有一级菜单允许图标）', async () => {
    const { service, prisma } = buildService([node('dir', 'DIRECTORY')]);
    await service.create({
      type: 'MENU',
      name: '子页面',
      parentId: 'dir',
      icon: 'ri:user-line',
      sort: 0,
      visible: true,
      status: 'ENABLED',
    });
    expect(prisma.permission.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ parentId: 'dir', icon: null }),
    });
  });

  it('create：一级节点保留 icon', async () => {
    const { service, prisma } = buildService([]);
    await service.create({
      type: 'DIRECTORY',
      name: '一级目录',
      icon: 'ri:folder-2-line',
      sort: 0,
      visible: true,
      status: 'ENABLED',
    });
    expect(prisma.permission.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ parentId: null, icon: 'ri:folder-2-line' }),
    });
  });

  it('update：子节点更新时强制清空 icon', async () => {
    const { service, prisma } = buildService([
      node('dir', 'DIRECTORY'),
      node('child', 'MENU', 'dir', 0, null, 'ri:user-line'),
    ]);
    await service.update('child', { icon: 'ri:user-line' });
    expect(prisma.permission.update).toHaveBeenCalledWith({
      where: { id: 'child' },
      data: expect.objectContaining({ icon: null }),
    });
  });

  it('update：把一级节点移到子级时清空 icon', async () => {
    const { service, prisma } = buildService([
      node('root', 'DIRECTORY', null, 0, null, 'ri:folder-2-line'),
      node('dir', 'DIRECTORY'),
    ]);
    await service.update('root', { parentId: 'dir' });
    expect(prisma.permission.update).toHaveBeenCalledWith({
      where: { id: 'root' },
      data: expect.objectContaining({ parentId: 'dir', icon: null }),
    });
  });

  it('update：把按钮改成无码 → 400', async () => {
    const { service } = buildService([node('btn', 'BUTTON', null, 0, 'system:user:create')]);
    await expect(service.update('btn', { code: null })).rejects.toThrow(BadRequestException);
  });

  it('update：移动到自身 → 409', async () => {
    const { service } = buildService([node('a', 'DIRECTORY')]);
    await expect(service.update('a', { parentId: 'a' })).rejects.toThrow(ConflictException);
  });

  it('update：移动到自己的子孙 → 409（防环）', async () => {
    const { service } = buildService([
      node('a', 'DIRECTORY'),
      node('b', 'MENU', 'a'),
      node('c', 'BUTTON', 'b', 0, 'x:y:z'),
    ]);
    await expect(service.update('a', { parentId: 'c' })).rejects.toThrow(ConflictException);
  });

  it('remove：有子节点 → 409', async () => {
    const { service } = buildService([node('a', 'DIRECTORY')], 2);
    await expect(service.remove('a')).rejects.toThrow(ConflictException);
  });

  it('remove：叶子节点删除成功（逻辑删除）并失效缓存', async () => {
    const { service, prisma, permCache } = buildService([node('leaf', 'BUTTON', null, 0, 'a:b:c')]);
    const result = await service.remove('leaf');
    expect(result).toEqual({ id: 'leaf' });
    expect(prisma.permission.update).toHaveBeenCalled();
    expect(prisma.permission.delete).not.toHaveBeenCalled();
    expect(permCache.bumpVersion).toHaveBeenCalled();
  });
});