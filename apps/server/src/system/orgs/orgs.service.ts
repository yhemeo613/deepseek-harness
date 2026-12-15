import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { softDelete } from '../../common/prisma/soft-delete.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import type { CreateOrgDto, UpdateOrgDto } from './dto/orgs.dto.js';

export interface OrgNode {
  id: string;
  name: string;
  code: string;
  parentId: string | null;
  sort: number;
  status: 'ENABLED' | 'DISABLED';
  children: OrgNode[];
}

interface OrgRow {
  id: string;
  name: string;
  code: string;
  parentId: string | null;
  sort: number;
  status: 'ENABLED' | 'DISABLED';
}

/** 扁平部门列表 → 树（父节点缺失时提升为根，避免节点丢失） */
export function buildOrgTree(rows: OrgRow[]): OrgNode[] {
  const nodes = new Map<string, OrgNode>();
  for (const row of rows) nodes.set(row.id, { ...row, children: [] });

  const roots: OrgNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  const sortRecursive = (list: OrgNode[]): void => {
    list.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    for (const item of list) sortRecursive(item.children);
  };
  sortRecursive(roots);
  return roots;
}

/**
 * 组织架构服务：
 * - 树查询
 * - 创建/更新（防环：新父节点不能是自身或自身后代）
 * - 删除保护：有子部门或有成员时拒绝（409）
 */
@Injectable()
export class OrgsService {
  constructor(private readonly prisma: PrismaService) {}

  async tree(): Promise<OrgNode[]> {
    const rows = await this.prisma.organization.findMany({
      select: {
        id: true,
        name: true,
        code: true,
        parentId: true,
        sort: true,
        status: true,
      },
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
    });
    return buildOrgTree(rows);
  }

  async create(dto: CreateOrgDto) {
    if (dto.parentId) {
      await this.assertExists(dto.parentId);
    }
    const created = await this.prisma.organization.create({
      data: {
        name: dto.name,
        code: dto.code,
        parentId: dto.parentId ?? null,
        sort: dto.sort,
        status: dto.status,
      },
    });
    AuditContext.set({ targetId: created.id, after: created });
    return created;
  }

  async update(id: string, dto: UpdateOrgDto) {
    const before = await this.assertExists(id);

    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === id) {
        throw new ConflictException('父部门不能是自身');
      }
      await this.assertExists(dto.parentId);
      await this.assertNoCycle(id, dto.parentId);
    }

    const updated = await this.prisma.organization.update({
      where: { id },
      data: {
        name: dto.name,
        code: dto.code,
        parentId: dto.parentId,
        sort: dto.sort,
        status: dto.status,
      },
    });
    AuditContext.set({ targetId: id, before, after: updated });
    return updated;
  }

  async remove(id: string): Promise<{ id: string }> {
    const before = await this.assertExists(id);

    const [children, members] = await Promise.all([
      this.prisma.organization.count({ where: { parentId: id } }),
      this.prisma.user.count({ where: { orgId: id } }),
    ]);
    if (children > 0) {
      throw new ConflictException(`该部门下仍有 ${children} 个子部门，无法删除`);
    }
    if (members > 0) {
      throw new ConflictException(`该部门下仍有 ${members} 名成员，无法删除`);
    }

    // 逻辑删除：保留行，仅写 deletedAt / deletedBy
    await softDelete(this.prisma.organization, id);
    AuditContext.set({ targetId: id, before });
    return { id };
  }

  private async assertExists(id: string) {
    const found = await this.prisma.organization.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('部门不存在');
    return found;
  }

  /** 防环：从目标父节点向上回溯，若遇到自身则成环 */
  private async assertNoCycle(id: string, newParentId: string): Promise<void> {
    const rows = await this.prisma.organization.findMany({
      select: { id: true, parentId: true },
    });
    const parentOf = new Map(rows.map((row) => [row.id, row.parentId]));

    let cursor: string | null = newParentId;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === id) {
        throw new ConflictException('不能将部门移动到自身或其子部门下');
      }
      if (seen.has(cursor)) break; // 脏数据兜底：已有环则终止
      seen.add(cursor);
      cursor = parentOf.get(cursor) ?? null;
    }
  }
}