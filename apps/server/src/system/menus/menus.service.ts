import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PermCacheService } from '../../common/utils/perm-cache.js';
import { softDelete } from '../../common/prisma/soft-delete.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import type { CreateMenuDto, UpdateMenuDto } from './dto/menus.dto.js';
import type { PermissionType } from '../../generated/prisma/client.js';

export interface PermissionNode {
  id: string;
  parentId: string | null;
  type: PermissionType;
  name: string;
  code: string | null;
  path: string | null;
  component: string | null;
  icon: string | null;
  sort: number;
  visible: boolean;
  status: 'ENABLED' | 'DISABLED';
  children: PermissionNode[];
}

interface PermissionRow {
  id: string;
  parentId: string | null;
  type: PermissionType;
  name: string;
  code: string | null;
  path: string | null;
  component: string | null;
  icon: string | null;
  sort: number;
  visible: boolean;
  status: 'ENABLED' | 'DISABLED';
}

/** 扁平权限列表 → 树（父节点缺失时提升为根） */
export function buildPermissionTree(rows: PermissionRow[]): PermissionNode[] {
  const nodes = new Map<string, PermissionNode>();
  for (const row of rows) nodes.set(row.id, { ...row, children: [] });

  const roots: PermissionNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  const sortRecursive = (list: PermissionNode[]): void => {
    list.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    for (const item of list) sortRecursive(item.children);
  };
  sortRecursive(roots);
  return roots;
}

/**
 * 菜单/权限树管理：
 * - 四类节点（目录/页面/按钮/接口）同树维护
 * - 按钮与接口必须有权限码
 * - 删除前必须无子节点；任何变更都失效权限缓存
 */
@Injectable()
export class MenusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permCache: PermCacheService,
  ) {}

  async tree(): Promise<PermissionNode[]> {
    const rows = await this.prisma.permission.findMany({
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
        visible: true,
        status: true,
      },
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
    });
    return buildPermissionTree(rows);
  }

  async create(dto: CreateMenuDto) {
    if (dto.parentId) {
      await this.assertExists(dto.parentId);
    }
    const created = await this.prisma.permission.create({
      data: {
        parentId: dto.parentId ?? null,
        type: dto.type,
        name: dto.name,
        code: dto.code ?? null,
        path: dto.path ?? null,
        component: dto.component ?? null,
        // 只有一级菜单允许图标；数据库另有 CHECK 约束兜底
        icon: dto.parentId ? null : (dto.icon ?? null),
        sort: dto.sort,
        visible: dto.visible,
        status: dto.status,
      },
    });
    await this.permCache.bumpVersion();
    AuditContext.set({ targetId: created.id, after: created });
    return created;
  }

  async update(id: string, dto: UpdateMenuDto) {
    const existing = await this.prisma.permission.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('权限节点不存在');

    const finalType = dto.type ?? existing.type;
    const finalCode = dto.code !== undefined ? dto.code : existing.code;
    // 落库后的父节点：未传 parentId 时沿用原值
    const finalParentId = dto.parentId !== undefined ? dto.parentId : existing.parentId;
    if ((finalType === 'BUTTON' || finalType === 'API') && !finalCode) {
      throw new BadRequestException('按钮与接口节点必须提供权限码');
    }

    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === id) {
        throw new ConflictException('父节点不能是自身');
      }
      await this.assertExists(dto.parentId);
      await this.assertNoCycle(id, dto.parentId);
    }

    const updated = await this.prisma.permission.update({
      where: { id },
      data: {
        parentId: dto.parentId,
        type: dto.type,
        name: dto.name,
        code: dto.code,
        path: dto.path,
        component: dto.component,
        // 子节点一律清空图标；一级节点才使用传入值
        icon: finalParentId ? null : dto.icon,
        sort: dto.sort,
        visible: dto.visible,
        status: dto.status,
      },
    });
    await this.permCache.bumpVersion();
    AuditContext.set({ targetId: id, before: existing, after: updated });
    return updated;
  }

  async remove(id: string): Promise<{ id: string }> {
    const before = await this.assertExists(id);

    const children = await this.prisma.permission.count({ where: { parentId: id } });
    if (children > 0) {
      throw new ConflictException(`该节点下仍有 ${children} 个子节点，无法删除`);
    }

    // 逻辑删除：保留行，仅写 deletedAt / deletedBy
    await softDelete(this.prisma.permission, id);
    AuditContext.set({ targetId: id, before });
    await this.permCache.bumpVersion();
    return { id };
  }

  private async assertExists(id: string) {
    const found = await this.prisma.permission.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('权限节点不存在');
    return found;
  }

  private async assertNoCycle(id: string, newParentId: string): Promise<void> {
    const rows = await this.prisma.permission.findMany({
      select: { id: true, parentId: true },
    });
    const parentOf = new Map(rows.map((row) => [row.id, row.parentId]));

    let cursor: string | null = newParentId;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === id) {
        throw new ConflictException('不能将节点移动到自身或其子节点下');
      }
      if (seen.has(cursor)) break;
      seen.add(cursor);
      cursor = parentOf.get(cursor) ?? null;
    }
  }
}