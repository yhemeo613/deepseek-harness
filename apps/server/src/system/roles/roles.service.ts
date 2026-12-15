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
import { paginate, prismaSkipTake, type PageResult } from '../../common/utils/pagination.util.js';
import type {
  AssignPermissionsDto,
  AssignRoleUsersDto,
  CreateRoleDto,
  ListRolesQueryDto,
  UpdateRoleDto,
} from './dto/roles.dto.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * 角色管理：
 * - 内置角色（isBuiltin）不可删除，code/name 不可修改
 * - 权限/成员分配为全量替换，成功后 bump 权限版本，使在线用户即时生效
 */
@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permCache: PermCacheService,
  ) {}

  async list(query: ListRolesQueryDto): Promise<PageResult<unknown>> {
    const { skip, take } = prismaSkipTake(query.page, query.size);
    const where: Prisma.RoleWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { code: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.role.findMany({
        where,
        skip,
        take,
        orderBy: [{ isBuiltin: 'desc' }, { createdAt: 'asc' }],
        include: { _count: { select: { users: true, permissions: true } } },
      }),
      this.prisma.role.count({ where }),
    ]);

    return paginate(
      items.map(({ _count, ...role }) => ({
        ...role,
        userCount: _count.users,
        permissionCount: _count.permissions,
      })),
      total,
      query.page,
      query.size,
    );
  }

  async detail(id: string) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: {
        permissions: { select: { permissionId: true } },
        _count: { select: { users: true } },
      },
    });
    if (!role) throw new NotFoundException('角色不存在');

    const { permissions, _count, ...rest } = role;
    return {
      ...rest,
      permissionIds: permissions.map((item) => item.permissionId),
      userCount: _count.users,
    };
  }

  async create(dto: CreateRoleDto) {
    const created = await this.prisma.role.create({
      data: {
        code: dto.code,
        name: dto.name,
        dataScope: dto.dataScope,
        status: dto.status,
        remark: dto.remark,
      },
    });
    AuditContext.set({ targetId: created.id, after: created });
    return created;
  }

  async update(id: string, dto: UpdateRoleDto) {
    const role = await this.prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundException('角色不存在');

    if (role.isBuiltin) {
      if (dto.code !== undefined && dto.code !== role.code) {
        throw new ConflictException('内置角色不允许修改编码');
      }
      if (dto.name !== undefined && dto.name !== role.name) {
        throw new ConflictException('内置角色不允许修改名称');
      }
    }

    const updated = await this.prisma.role.update({
      where: { id },
      data: {
        code: dto.code,
        name: dto.name,
        dataScope: dto.dataScope,
        status: dto.status,
        remark: dto.remark,
      },
    });
    await this.permCache.bumpVersion();
    AuditContext.set({ targetId: id, before: role, after: updated });
    return updated;
  }

  async remove(id: string): Promise<{ id: string }> {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!role) throw new NotFoundException('角色不存在');
    if (role.isBuiltin) {
      throw new ConflictException('内置角色不允许删除');
    }
    if (role._count.users > 0) {
      throw new ConflictException(`该角色仍绑定 ${role._count.users} 名成员，请先解除绑定`);
    }

    // 逻辑删除：保留行，仅写 deletedAt / deletedBy
    await softDelete(this.prisma.role, id);
    AuditContext.set({ targetId: id, before: role });
    await this.permCache.bumpVersion();
    return { id };
  }

  /** 全量替换角色权限 */
  async assignPermissions(id: string, dto: AssignPermissionsDto) {
    const role = await this.prisma.role.findUnique({ where: { id }, select: { id: true } });
    if (!role) throw new NotFoundException('角色不存在');

    const uniqueIds = [...new Set(dto.permissionIds)];
    if (uniqueIds.length > 0) {
      const found = await this.prisma.permission.count({ where: { id: { in: uniqueIds } } });
      if (found !== uniqueIds.length) {
        throw new BadRequestException('存在无效的权限节点 ID');
      }
    }

    await this.prisma.$transaction([
      this.prisma.rolePermissionBinding.deleteMany({ where: { roleId: id } }),
      this.prisma.rolePermissionBinding.createMany({
        data: uniqueIds.map((permissionId) => ({ roleId: id, permissionId })),
      }),
    ]);

    await this.permCache.bumpVersion();
    AuditContext.set({ targetId: id, after: { permissionIds: uniqueIds } });
    return { roleId: id, permissionIds: uniqueIds };
  }

  /** 全量替换角色成员 */
  async assignUsers(id: string, dto: AssignRoleUsersDto) {
    const role = await this.prisma.role.findUnique({ where: { id }, select: { id: true } });
    if (!role) throw new NotFoundException('角色不存在');

    const uniqueIds = [...new Set(dto.userIds)];
    if (uniqueIds.length > 0) {
      const found = await this.prisma.user.count({ where: { id: { in: uniqueIds } } });
      if (found !== uniqueIds.length) {
        throw new BadRequestException('存在无效的用户 ID');
      }
    }

    await this.prisma.$transaction([
      this.prisma.userRoleBinding.deleteMany({ where: { roleId: id } }),
      this.prisma.userRoleBinding.createMany({
        data: uniqueIds.map((userId) => ({ roleId: id, userId })),
      }),
    ]);

    await this.permCache.bumpVersion();
    AuditContext.set({ targetId: id, after: { userIds: uniqueIds } });
    return { roleId: id, userIds: uniqueIds };
  }
}