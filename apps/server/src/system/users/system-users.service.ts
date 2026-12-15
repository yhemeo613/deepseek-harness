import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PermCacheService } from '../../common/utils/perm-cache.js';
import { softDelete } from '../../common/prisma/soft-delete.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import { paginate, prismaSkipTake, type PageResult } from '../../common/utils/pagination.util.js';
import type {
  AssignUserRolesDto,
  CreateSystemUserDto,
  ListSystemUsersQueryDto,
  ResetPasswordDto,
  UpdateSystemUserDto,
} from './dto/system-users.dto.js';
import type { Env } from '../../config/env.schema.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * 成员（用户）管理：
 * - 内置用户（admin）不可删除、不可禁用
 * - 创建/重置密码走统一密码策略（zod）
 * - 角色变更立即失效权限缓存
 * - 对外响应绝不包含 passwordHash
 */
@Injectable()
export class SystemUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permCache: PermCacheService,
    private readonly configService: ConfigService<Env, true>,
  ) {}

  async list(query: ListSystemUsersQueryDto): Promise<PageResult<unknown>> {
    const { skip, take } = prismaSkipTake(query.page, query.size);
    const where: Prisma.UserWhereInput = {
      ...(query.orgId ? { orgId: query.orgId } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' } },
              { username: { contains: query.q, mode: 'insensitive' } },
              { name: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        skip,
        take,
        orderBy: [{ createdAt: 'asc' }],
        include: {
          org: { select: { id: true, name: true } },
          roles: { select: { role: { select: { id: true, code: true, name: true } } } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return paginate(
      items.map((user) => this.toPublicUserWithRelations(user)),
      total,
      query.page,
      query.size,
    );
  }

  async create(dto: CreateSystemUserDto) {
    if (dto.orgId) {
      await this.assertOrgExists(dto.orgId);
    }
    const roleIds = dto.roleIds ? [...new Set(dto.roleIds)] : [];
    if (roleIds.length > 0) {
      await this.assertRolesExist(roleIds);
    }

    const passwordHash = await bcrypt.hash(
      dto.password,
      this.configService.get('BCRYPT_ROUNDS', { infer: true })!,
    );

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          username: dto.username ?? null,
          email: dto.email.toLowerCase(),
          passwordHash,
          name: dto.name ?? null,
          orgId: dto.orgId ?? null,
          roles: {
            create: roleIds.map((roleId) => ({
              roleId,
              createdBy: AuditContext.actorId() ?? 'system',
            })),
          },
        },
        include: {
          org: { select: { id: true, name: true } },
          roles: { select: { role: { select: { id: true, code: true, name: true } } } },
        },
      });
      return created;
    });

    await this.permCache.bumpVersion();
    AuditContext.set({ targetId: user.id, after: this.toPublicUserWithRelations(user) });
    return this.toPublicUserWithRelations(user);
  }

  async update(id: string, dto: UpdateSystemUserDto) {
    const before = await this.findOrThrow(id);

    if (before.isBuiltin && dto.isActive === false) {
      throw new ConflictException('内置用户不允许禁用');
    }
    if (dto.orgId) {
      await this.assertOrgExists(dto.orgId);
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        email: dto.email?.toLowerCase(),
        name: dto.name,
        orgId: dto.orgId,
        isActive: dto.isActive,
      },
      include: {
        org: { select: { id: true, name: true } },
        roles: { select: { role: { select: { id: true, code: true, name: true } } } },
      },
    });

    await this.permCache.bumpVersion();
    AuditContext.set({ targetId: id, before, after: this.toPublicUserWithRelations(updated) });
    return this.toPublicUserWithRelations(updated);
  }

  async remove(id: string): Promise<{ id: string }> {
    const user = await this.findOrThrow(id);
    if (user.isBuiltin) {
      throw new ConflictException('内置用户不允许删除');
    }

    // 逻辑删除：保留行，仅写 deletedAt / deletedBy
    await softDelete(this.prisma.user, id);
    AuditContext.set({ targetId: id, before: user });
    await this.permCache.bumpVersion();
    return { id };
  }

  /** 全量替换成员角色 */
  async assignRoles(id: string, dto: AssignUserRolesDto) {
    await this.findOrThrow(id);

    const roleIds = [...new Set(dto.roleIds)];
    if (roleIds.length > 0) {
      await this.assertRolesExist(roleIds);
    }

    await this.prisma.$transaction([
      this.prisma.userRoleBinding.deleteMany({ where: { userId: id } }),
      this.prisma.userRoleBinding.createMany({
        data: roleIds.map((roleId) => ({ userId: id, roleId })),
      }),
    ]);

    await this.permCache.bumpVersion();
    AuditContext.set({ targetId: id, after: { roleIds } });
    return { userId: id, roleIds };
  }

  async updateStatus(id: string, isActive: boolean) {
    const user = await this.findOrThrow(id);
    if (user.isBuiltin && !isActive) {
      throw new ConflictException('内置用户不允许禁用');
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { isActive },
      select: { id: true, isActive: true },
    });
    await this.permCache.bumpVersion();
    AuditContext.set({ targetId: id, after: updated });
    return updated;
  }

  async resetPassword(id: string, dto: ResetPasswordDto) {
    await this.findOrThrow(id);

    const passwordHash = await bcrypt.hash(
      dto.newPassword,
      this.configService.get('BCRYPT_ROUNDS', { infer: true })!,
    );
    await this.prisma.user.update({ where: { id }, data: { passwordHash } });
    return { id, reset: true };
  }

  private async findOrThrow(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('用户不存在');
    return user;
  }

  private async assertOrgExists(orgId: string): Promise<void> {
    const found = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true },
    });
    if (!found) throw new NotFoundException('部门不存在');
  }

  private async assertRolesExist(roleIds: string[]): Promise<void> {
    const found = await this.prisma.role.count({ where: { id: { in: roleIds } } });
    if (found !== roleIds.length) {
      throw new BadRequestException('存在无效的角色 ID');
    }
  }

  private toPublicUserWithRelations(user: {
    id: string;
    username: string | null;
    email: string;
    name: string | null;
    role: string;
    isActive: boolean;
    isBuiltin: boolean;
    createdAt: Date;
    updatedAt: Date;
    org?: { id: string; name: string } | null;
    roles?: Array<{ role: { id: string; code: string; name: string } }>;
  }) {
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      name: user.name,
      role: user.role,
      isActive: user.isActive,
      isBuiltin: user.isBuiltin,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      org: user.org ?? null,
      roles: (user.roles ?? []).map((binding) => binding.role),
    };
  }
}