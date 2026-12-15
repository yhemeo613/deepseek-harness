import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { RedisService } from '../../redis/redis.service.js';
import type { PermissionType } from '../../generated/prisma/client.js';

/**
 * 权限缓存（版本化键）。
 *
 * 版本号 perm:ver 在角色/权限/绑定变更时 INCR；所有用户级键都带版本前缀，
 * 因此失效只需 O(1) 一次自增，旧键靠 TTL 自然过期，无需逐用户删除。
 */

export const PERM_VERSION_KEY = 'perm:ver';
export const PERM_CACHE_TTL_SEC = 3600;
export const SUPER_ADMIN_ROLE_CODE = 'super_admin';

export const codesCacheKey = (version: number, userId: string): string =>
  `perm:codes:v${version}:user:${userId}`;
export const menusCacheKey = (version: number, userId: string): string =>
  `perm:menus:v${version}:user:${userId}`;

export interface MenuNode {
  id: string;
  parentId: string | null;
  type: PermissionType;
  name: string;
  code: string | null;
  path: string | null;
  component: string | null;
  icon: string | null;
  sort: number;
  children: MenuNode[];
}

export interface PermissionRow {
  id: string;
  parentId: string | null;
  type: PermissionType;
  name: string;
  code: string | null;
  path: string | null;
  component: string | null;
  icon: string | null;
  sort: number;
}

/**
 * 将扁平的目录/页面节点组装为树（纯函数，便于单测）。
 * 父节点不在集合内的节点会被提升为根，避免出现孤儿分支。
 */
export function buildMenuTree(rows: PermissionRow[]): MenuNode[] {
  const nodes = new Map<string, MenuNode>();
  for (const row of rows) {
    nodes.set(row.id, { ...row, children: [] });
  }

  const roots: MenuNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortRecursive = (list: MenuNode[]): void => {
    list.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    for (const item of list) sortRecursive(item.children);
  };
  sortRecursive(roots);
  return roots;
}

/** 补齐祖先节点：命中某个页面时，其上级目录必须一起下发 */
export function withAncestors(
  allowedIds: Set<string>,
  allRows: Array<Pick<PermissionRow, 'id' | 'parentId'>>,
): Set<string> {
  const parentOf = new Map(allRows.map((row) => [row.id, row.parentId]));
  const result = new Set(allowedIds);
  for (const id of allowedIds) {
    let parentId = parentOf.get(id) ?? null;
    while (parentId && !result.has(parentId)) {
      result.add(parentId);
      parentId = parentOf.get(parentId) ?? null;
    }
  }
  return result;
}

@Injectable()
export class PermCacheService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** 当前权限版本；键不存在时为 0（首次 bump 得到 1，避免与默认值撞车） */
  async currentVersion(): Promise<number> {
    const raw = await this.redis.get(PERM_VERSION_KEY);
    const parsed = raw ? Number(raw) : Number.NaN;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }

  /** 失效所有用户级权限缓存（O(1)） */
  async bumpVersion(): Promise<number> {
    return this.redis.client.incr(PERM_VERSION_KEY);
  }

  /** 用户是否超级管理员（按角色 code 判定） */
  async isSuperAdmin(userId: string): Promise<boolean> {
    const hit = await this.prisma.userRoleBinding.findFirst({
      where: { userId, role: { code: SUPER_ADMIN_ROLE_CODE, status: 'ENABLED' } },
      select: { roleId: true },
    });
    return hit !== null;
  }

  /** 用户全部权限码（含按钮与接口），带缓存 */
  async getGrantedCodes(userId: string): Promise<string[]> {
    const version = await this.currentVersion();
    const key = codesCacheKey(version, userId);
    const cached = await this.redis.get(key);
    if (cached) {
      return JSON.parse(cached) as string[];
    }

    const codes = await this.loadCodes(userId);
    await this.redis.set(key, JSON.stringify(codes), PERM_CACHE_TTL_SEC);
    return codes;
  }

  /** 用户可见菜单树（仅目录与页面），带缓存 */
  async getMenus(userId: string): Promise<MenuNode[]> {
    const version = await this.currentVersion();
    const key = menusCacheKey(version, userId);
    const cached = await this.redis.get(key);
    if (cached) {
      return JSON.parse(cached) as MenuNode[];
    }

    const menus = await this.loadMenus(userId);
    await this.redis.set(key, JSON.stringify(menus), PERM_CACHE_TTL_SEC);
    return menus;
  }

  private async loadCodes(userId: string): Promise<string[]> {
    if (await this.isSuperAdmin(userId)) {
      const all = await this.prisma.permission.findMany({
        where: { status: 'ENABLED', code: { not: null } },
        select: { code: true },
        orderBy: { code: 'asc' },
      });
      return all.map((row) => row.code as string);
    }

    const bindings = await this.prisma.userRoleBinding.findMany({
      where: { userId, role: { status: 'ENABLED' } },
      select: {
        role: {
          select: {
            permissions: {
              select: { permission: { select: { code: true, status: true } } },
            },
          },
        },
      },
    });

    const codes = new Set<string>();
    for (const binding of bindings) {
      for (const rp of binding.role.permissions) {
        if (rp.permission.status === 'ENABLED' && rp.permission.code) {
          codes.add(rp.permission.code);
        }
      }
    }
    return [...codes].sort();
  }

  private async loadMenus(userId: string): Promise<MenuNode[]> {
    const rows = await this.prisma.permission.findMany({
      where: { type: { in: ['DIRECTORY', 'MENU'] }, status: 'ENABLED' },
      select: {
        id: true,
        parentId: true,
        type: true,
        name: true,
        code: true,
        path: true,
        component: true,
        icon: true,
        sort: true,
      },
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
    });

    let allowedIds: Set<string>;
    if (await this.isSuperAdmin(userId)) {
      allowedIds = new Set(rows.map((row) => row.id));
    } else {
      const bindings = await this.prisma.userRoleBinding.findMany({
        where: { userId, role: { status: 'ENABLED' } },
        select: {
          role: {
            select: {
              permissions: {
                select: {
                  permission: { select: { id: true, type: true, status: true } },
                },
              },
            },
          },
        },
      });

      const granted = new Set<string>();
      for (const binding of bindings) {
        for (const rp of binding.role.permissions) {
          if (
            rp.permission.status === 'ENABLED' &&
            (rp.permission.type === 'DIRECTORY' || rp.permission.type === 'MENU')
          ) {
            granted.add(rp.permission.id);
          }
        }
      }
      allowedIds = withAncestors(granted, rows);
    }

    return buildMenuTree(rows.filter((row) => allowedIds.has(row.id)));
  }
}