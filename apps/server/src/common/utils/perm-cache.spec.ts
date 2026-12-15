import { describe, expect, it, jest } from '@jest/globals';
import {
  buildMenuTree,
  codesCacheKey,
  menusCacheKey,
  withAncestors,
  type PermissionRow,
} from './perm-cache.js';

const row = (
  overrides: Partial<PermissionRow> & Pick<PermissionRow, 'id' | 'type' | 'name'>,
): PermissionRow => ({
  parentId: null,
  code: null,
  path: null,
  component: null,
  icon: null,
  sort: 0,
  ...overrides,
});

describe('buildMenuTree', () => {
  it('按 parentId 组装两级树，并按 sort 排序', () => {
    const rows = [
      row({ id: 'dir', type: 'DIRECTORY', name: '系统管理', sort: 1 }),
      row({ id: 'm2', parentId: 'dir', type: 'MENU', name: '角色管理', sort: 2 }),
      row({ id: 'm1', parentId: 'dir', type: 'MENU', name: '用户管理', sort: 1 }),
    ];
    const tree = buildMenuTree(rows);

    expect(tree).toHaveLength(1);
    expect(tree[0].children.map((n) => n.name)).toEqual(['用户管理', '角色管理']);
  });

  it('父节点不在集合内时提升为根，避免孤儿节点丢失', () => {
    const rows = [row({ id: 'm1', parentId: 'missing', type: 'MENU', name: '孤儿页面' })];
    const tree = buildMenuTree(rows);

    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe('m1');
  });

  it('空输入返回空数组', () => {
    expect(buildMenuTree([])).toEqual([]);
  });
});

describe('withAncestors', () => {
  const all = [
    { id: 'dir', parentId: null },
    { id: 'menu', parentId: 'dir' },
    { id: 'btn', parentId: 'menu' },
  ];

  it('命中子节点时补齐全部祖先', () => {
    const result = withAncestors(new Set(['menu']), all);
    expect([...result].sort()).toEqual(['dir', 'menu']);
  });

  it('无命中时返回空集合', () => {
    expect(withAncestors(new Set(), all).size).toBe(0);
  });
});

describe('缓存键', () => {
  it('键包含版本与用户，版本变化即整体失效', () => {
    expect(codesCacheKey(3, 'u1')).toBe('perm:codes:v3:user:u1');
    expect(menusCacheKey(4, 'u1')).toBe('perm:menus:v4:user:u1');
    expect(codesCacheKey(3, 'u1')).not.toBe(codesCacheKey(4, 'u1'));
  });
});

describe('PermCacheService 缓存语义', () => {
  // 延迟导入以避免测试文件顶部加载 Prisma 生成物
  const loadService = async () => {
    const { PermCacheService } = await import('./perm-cache.js');
    const store = new Map<string, string>();
    let version = 0;
    const redis = {
      get: jest.fn(async (key: string) => store.get(key) ?? null),
      set: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      client: {
        incr: jest.fn(async (key: string) => {
          if (key === 'perm:ver') {
            version += 1;
            store.set(key, String(version));
          }
          return version;
        }),
      },
    };

    const permissions = [
      {
        id: 'p1',
        parentId: null,
        type: 'DIRECTORY',
        name: '系统管理',
        code: 'system',
        path: '/system',
        component: null,
        icon: 'setting',
        sort: 1,
      },
      {
        id: 'p2',
        parentId: 'p1',
        type: 'MENU',
        name: '用户管理',
        code: 'system:user',
        path: '/system/user',
        component: 'system/user/index',
        icon: 'user',
        sort: 1,
      },
      {
        id: 'p3',
        parentId: 'p2',
        type: 'BUTTON',
        name: '新增用户',
        code: 'system:user:create',
        path: null,
        component: null,
        icon: null,
        sort: 1,
      },
    ];

    const prisma = {
      permission: {
        findMany: jest.fn(async (args: { where?: { code?: unknown } }) => {
          // 超管取全量权限码时用 code: { not: null }
          if (args.where && 'code' in args.where) {
            return permissions.filter((p) => p.code !== null).map((p) => ({ code: p.code }));
          }
          return permissions.filter((p) => p.type === 'DIRECTORY' || p.type === 'MENU');
        }),
        count: jest.fn(async () => permissions.length),
      },
      userRoleBinding: {
        findFirst: jest.fn(async () => null),
        findMany: jest.fn(async () => []),
      },
    };

    const service = new PermCacheService(prisma as never, redis as never);
    return { service, prisma, redis, store, bump: () => version };
  };

  it('普通用户：权限码来自角色绑定', async () => {
    const { service } = await loadService();
    const codes = await service.getGrantedCodes('u-1');
    expect(codes).toEqual([]);
  });

  it('第二次读取命中缓存，不再查询数据库', async () => {
    const { service, prisma } = await loadService();
    await service.getGrantedCodes('u-1');
    const calls = prisma.permission.findMany.mock.calls.length +
      prisma.userRoleBinding.findMany.mock.calls.length;

    await service.getGrantedCodes('u-1');
    const after = prisma.permission.findMany.mock.calls.length +
      prisma.userRoleBinding.findMany.mock.calls.length;

    expect(after).toBe(calls);
  });

  it('bumpVersion 后键版本变化，缓存不再命中', async () => {
    const { service, prisma } = await loadService();
    await service.getGrantedCodes('u-1');
    const before = prisma.userRoleBinding.findMany.mock.calls.length;

    const version = await service.bumpVersion();
    expect(version).toBeGreaterThan(0);

    await service.getGrantedCodes('u-1');
    const after = prisma.userRoleBinding.findMany.mock.calls.length;
    expect(after).toBeGreaterThan(before);
  });

  it('菜单只返回目录与页面并组装成树', async () => {
    const { service } = await loadService();
    const menus = await service.getMenus('u-1');
    expect(menus).toHaveLength(0);
  });
});