import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { DocSpace } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { paginate } from '../../common/utils/pagination.util.js';
import type {
  ActivityQueryDto,
  DocumentActivityQueryDto,
} from './dto/activity.dto.js';

const SPACE_ACCESS = 'DOCS_403_SPACE_ACCESS';

const ACTIVITY_INCLUDE = {
  document: { select: { id: true, name: true, path: true, ext: true, deletedAt: true } },
} as const;

@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  private async getSpace(spaceId: string): Promise<DocSpace> {
    const space = await this.prisma.docSpace.findFirst({ where: { id: spaceId } });
    if (!space) throw new NotFoundException('空间不存在');
    return space;
  }

  private async assertRead(space: DocSpace, user: AuthUser): Promise<void> {
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    if (space.visibility === 'INTERNAL') return;
    const member = await this.prisma.docSpaceMember.findUnique({
      where: { spaceId_userId: { spaceId: space.id, userId: user.id } },
    });
    if (!member) throw new ForbiddenException(`${SPACE_ACCESS}: 无权访问该空间`);
  }

  async listSpace(spaceId: string, query: ActivityQueryDto, user: AuthUser) {
    const space = await this.getSpace(spaceId);
    await this.assertRead(space, user);

    const where = {
      spaceId,
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.docActivity.findMany({
        where,
        include: ACTIVITY_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.size,
        take: query.size,
      }),
      this.prisma.docActivity.count({ where }),
    ]);
    return paginate(items, total, query.page, query.size);
  }

  async listDocument(documentId: string, query: DocumentActivityQueryDto, user: AuthUser) {
    // 文档可能已进回收站：先按 activity 找到所属空间，再做读权限校验
    const anchor = await this.prisma.docActivity.findFirst({
      where: { documentId },
      select: { spaceId: true },
      orderBy: { createdAt: 'desc' },
    });
    if (!anchor) throw new NotFoundException('文档变更记录不存在');

    const space = await this.getSpace(anchor.spaceId);
    await this.assertRead(space, user);

    const where = { documentId };
    const [items, total] = await Promise.all([
      this.prisma.docActivity.findMany({
        where,
        include: ACTIVITY_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.size,
        take: query.size,
      }),
      this.prisma.docActivity.count({ where }),
    ]);
    return paginate(items, total, query.page, query.size);
  }
}