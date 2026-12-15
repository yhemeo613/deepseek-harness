import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditContext } from '../../common/audit/audit.context.js';

export const memberRoleSchema = z.enum(['VIEWER', 'EDITOR', 'OWNER']);
export const upsertMemberSchema = z.object({
  userId: z.string().min(1).max(64),
  role: memberRoleSchema.default('VIEWER'),
});
export const updateMemberSchema = z.object({ role: memberRoleSchema });

const SPACE_ACCESS = 'DOCS_403_SPACE_ACCESS';

/** 空间成员管理：仅空间 OWNER 或系统管理员 */
@Injectable()
export class MembersService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertOwner(spaceId: string, user: AuthUser): Promise<void> {
    const space = await this.prisma.docSpace.findFirst({ where: { id: spaceId } });
    if (!space) throw new NotFoundException('空间不存在');
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;

    const member = await this.prisma.docSpaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId: user.id } },
    });
    if (member?.role !== 'OWNER') {
      throw new ForbiddenException({
        code: SPACE_ACCESS,
        message: '仅空间 OWNER 或系统管理员可管理成员',
      });
    }
  }

  async list(spaceId: string, user: AuthUser) {
    await this.assertOwner(spaceId, user);
    const members = await this.prisma.docSpaceMember.findMany({
      where: { spaceId },
      include: {
        user: { select: { id: true, email: true, username: true, name: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return members.map((member) => ({
      userId: member.userId,
      role: member.role,
      user: member.user,
      createdAt: member.createdAt,
    }));
  }

  async upsert(
    spaceId: string,
    dto: z.infer<typeof upsertMemberSchema>,
    user: AuthUser,
  ) {
    await this.assertOwner(spaceId, user);
    const target = await this.prisma.user.findFirst({
      where: { id: dto.userId },
      select: { id: true, email: true, name: true },
    });
    if (!target) throw new NotFoundException('用户不存在');

    const member = await this.prisma.docSpaceMember.upsert({
      where: { spaceId_userId: { spaceId, userId: dto.userId } },
      update: { role: dto.role },
      create: {
        spaceId,
        userId: dto.userId,
        role: dto.role,
        createdBy: user.id,
      },
    });
    AuditContext.set({ targetId: dto.userId, after: { spaceId, role: member.role } });
    return { ...member, user: target };
  }

  async update(
    spaceId: string,
    userId: string,
    dto: z.infer<typeof updateMemberSchema>,
    user: AuthUser,
  ) {
    await this.assertOwner(spaceId, user);
    const existing = await this.prisma.docSpaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
    });
    if (!existing) throw new NotFoundException('成员不存在');

    if (existing.role === 'OWNER' && dto.role !== 'OWNER') {
      await this.assertNotLastOwner(spaceId, userId);
    }

    const member = await this.prisma.docSpaceMember.update({
      where: { spaceId_userId: { spaceId, userId } },
      data: { role: dto.role },
    });
    AuditContext.set({
      targetId: userId,
      before: { role: existing.role },
      after: { role: member.role },
    });
    return member;
  }

  async remove(spaceId: string, userId: string, user: AuthUser) {
    await this.assertOwner(spaceId, user);
    const existing = await this.prisma.docSpaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
    });
    if (!existing) throw new NotFoundException('成员不存在');
    if (existing.role === 'OWNER') {
      await this.assertNotLastOwner(spaceId, userId);
    }

    await this.prisma.docSpaceMember.delete({
      where: { spaceId_userId: { spaceId, userId } },
    });
    AuditContext.set({
      targetId: userId,
      before: { role: existing.role },
      after: { removed: true },
    });
    return { userId, removed: true };
  }

  private async assertNotLastOwner(spaceId: string, userId: string): Promise<void> {
    const owners = await this.prisma.docSpaceMember.count({
      where: { spaceId, role: 'OWNER', userId: { not: userId } },
    });
    if (owners === 0) {
      throw new ConflictException({
        code: 'DOCS_409_LAST_OWNER',
        message: '空间至少保留一个 OWNER',
      });
    }
  }
}