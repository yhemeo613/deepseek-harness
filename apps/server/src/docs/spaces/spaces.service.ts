import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { softDelete } from '../../common/prisma/soft-delete.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import type { AuthUser } from '../../auth/auth.types.js';
import type {
  DocSpace,
  DocSpaceMemberRole,
  DocSpaceStatus,
  DocSpaceVisibility,
} from '../../generated/prisma/client.js';
import type { CreateSpaceDto, UpdateSpaceDto } from '../dto/spaces.dto.js';
import { DOCS_ERROR_CODES, isUniqueConstraintError } from './error.util.js';

/** 空间访问上下文：可见性/成员校验后的空间与当前用户角色 */
export interface SpaceAccess {
  space: DocSpace;
  memberRole: DocSpaceMemberRole | null;
}

/**
 * 空间服务。
 *
 * 权限模型（P3-403 阶段）：
 * - 读：INTERNAL 全员可见；PRIVATE 仅空间成员可见；
 * - 写：空间成员 EDITOR/OWNER，或全局管理员；
 * - 空间名称/描述/可见性/状态/删除：仅 OWNER 或全局管理员。
 *
 * TODO(P3-409): 接入 docs:space:read / docs:space:create / docs:space:update /
 * docs:space:delete 权限码（本工单先做空间成员与可见性校验）。
 */
@Injectable()
export class SpacesService {
  constructor(private readonly prisma: PrismaService) {}

  /** 当前用户可见空间：INTERNAL 全部 + PRIVATE 仅本人是成员的空间 */
  async list(user: AuthUser) {
    const spaces = await this.prisma.docSpace.findMany({
      where:
        user.role === 'ADMIN'
          ? {}
          : {
              OR: [
                { visibility: 'INTERNAL' },
                { members: { some: { userId: user.id } } },
              ],
            },
      include: {
        members: { where: { userId: user.id }, select: { role: true } },
        _count: { select: { members: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    if (spaces.length === 0) return [];

    // 文档数只统计活跃文档；软删除扩展已自动附加 deletedAt = null
    const grouped = await this.prisma.docDocument.groupBy({
      by: ['spaceId'],
      where: {
        spaceId: { in: spaces.map((space) => space.id) },
        status: 'ACTIVE',
      },
      _count: { _all: true },
    });
    const documentCounts = new Map(
      grouped.map((row) => [row.spaceId, row._count._all]),
    );

    return spaces.map(({ members, _count, ...space }) => ({
      ...space,
      memberRole: members[0]?.role ?? null,
      memberCount: _count.members,
      documentCount: documentCounts.get(space.id) ?? 0,
    }));
  }

  /** 手动创建空间：创建者自动成为 OWNER（同一事务） */
  async create(dto: CreateSpaceDto, user: AuthUser) {
    const duplicated = await this.prisma.docSpace.findUnique({
      where: { slug: dto.slug },
      select: { id: true },
    });
    if (duplicated) {
      throw new ConflictException({
        code: DOCS_ERROR_CODES.SLUG_EXISTS,
        message: `空间 slug「${dto.slug}」已存在`,
      });
    }

    try {
      const space = await this.prisma.$transaction(async (tx) => {
        const created = await tx.docSpace.create({
          data: {
            name: dto.name,
            slug: dto.slug,
            description: dto.description ?? null,
            visibility: dto.visibility,
            ownerId: user.id,
            createdBy: user.id,
          },
        });
        await tx.docSpaceMember.create({
          data: {
            spaceId: created.id,
            userId: user.id,
            role: 'OWNER',
            createdBy: user.id,
          },
        });
        return created;
      });

      AuditContext.set({
        targetId: space.id,
        after: { name: space.name, slug: space.slug, visibility: space.visibility },
      });
      return { ...space, memberRole: 'OWNER' as DocSpaceMemberRole };
    } catch (error) {
      // 并发创建同 slug 时由数据库唯一索引兜底
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: DOCS_ERROR_CODES.SLUG_EXISTS,
          message: `空间 slug「${dto.slug}」已存在`,
        });
      }
      throw error;
    }
  }

  /** 空间详情：可见性校验后返回成员数、文档数与当前用户角色 */
  async get(id: string, user: AuthUser) {
    const { space, memberRole } = await this.requireSpaceAccess(id, user, 'read');

    const [memberCount, documentCount] = await Promise.all([
      this.prisma.docSpaceMember.count({ where: { spaceId: id } }),
      this.prisma.docDocument.count({
        where: { spaceId: id, status: 'ACTIVE' },
      }),
    ]);

    return { ...space, memberRole, memberCount, documentCount };
  }

  /** 更新空间：仅 OWNER 或全局管理员（slug 不可改） */
  async update(id: string, dto: UpdateSpaceDto, user: AuthUser) {
    const before = await this.loadSpace(id);
    const memberRole = await this.loadMemberRole(id, user.id);
    this.assertOwnerOrAdmin(memberRole, user);

    const data: {
      name?: string;
      description?: string | null;
      visibility?: DocSpaceVisibility;
      status?: DocSpaceStatus;
    } = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.visibility !== undefined) data.visibility = dto.visibility;
    if (dto.status !== undefined) data.status = dto.status;

    const updated = await this.prisma.docSpace.update({ where: { id }, data });
    AuditContext.set({
      targetId: id,
      before: { name: before.name, description: before.description, visibility: before.visibility, status: before.status },
      after: { name: updated.name, description: updated.description, visibility: updated.visibility, status: updated.status },
    });
    return { ...updated, memberRole };
  }

  /** 软删除空间：仅 OWNER 或全局管理员 */
  async remove(id: string, user: AuthUser): Promise<{ id: string }> {
    const before = await this.loadSpace(id);
    const memberRole = await this.loadMemberRole(id, user.id);
    this.assertOwnerOrAdmin(memberRole, user);

    await softDelete(this.prisma.docSpace, id, user.id);
    AuditContext.set({
      targetId: id,
      before: { name: before.name, slug: before.slug },
      after: { deleted: true },
    });
    return { id };
  }

  /**
   * 空间访问校验（供目录服务复用）：
   * - read：INTERNAL 全员可见，PRIVATE 仅成员可见；
   * - write：成员 EDITOR/OWNER 或全局管理员，且停用空间只读。
   */
  async requireSpaceAccess(
    spaceId: string,
    user: AuthUser,
    mode: 'read' | 'write',
  ): Promise<SpaceAccess> {
    const space = await this.loadSpace(spaceId);
    const memberRole = await this.loadMemberRole(spaceId, user.id);

    if (mode === 'read') {
      if (user.role === 'ADMIN') return { space, memberRole };
      const canView = space.visibility === 'INTERNAL' || memberRole !== null;
      if (!canView) {
        throw new ForbiddenException({
          code: DOCS_ERROR_CODES.SPACE_ACCESS_DENIED,
          message: '无权访问该空间',
        });
      }
      return { space, memberRole };
    }

    const isEditor = memberRole === 'OWNER' || memberRole === 'EDITOR';
    if (user.role !== 'ADMIN' && !isEditor) {
      throw new ForbiddenException({
        code: DOCS_ERROR_CODES.SPACE_ACCESS_DENIED,
        message: '无权修改该空间内容',
      });
    }
    if (space.status === 'DISABLED') {
      throw new ForbiddenException({
        code: DOCS_ERROR_CODES.SPACE_DISABLED,
        message: '空间已停用，仅允许查看',
      });
    }
    return { space, memberRole };
  }

  private async loadSpace(id: string): Promise<DocSpace> {
    const space = await this.prisma.docSpace.findUnique({ where: { id } });
    if (!space) {
      throw new NotFoundException({
        code: DOCS_ERROR_CODES.SPACE_NOT_FOUND,
        message: '空间不存在或已删除',
      });
    }
    return space;
  }

  private async loadMemberRole(
    spaceId: string,
    userId: string,
  ): Promise<DocSpaceMemberRole | null> {
    const member = await this.prisma.docSpaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  }

  private assertOwnerOrAdmin(
    memberRole: DocSpaceMemberRole | null,
    user: AuthUser,
  ): void {
    if (user.role === 'ADMIN' || memberRole === 'OWNER') return;
    throw new ForbiddenException({
      code: DOCS_ERROR_CODES.SPACE_ACCESS_DENIED,
      message: '仅空间 OWNER 或系统管理员可执行该操作',
    });
  }
}