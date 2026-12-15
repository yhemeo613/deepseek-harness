import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { paginate, prismaSkipTake } from '../../common/utils/pagination.util.js';
import type { ListLogsQueryDto } from './dto/logs.dto.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * 审计日志查询（只读）。
 *
 * 写日志由 AuditInterceptor 负责；本服务只提供管理端检索，
 * 因此不走软删除扩展（log_oper 本就不参与软删除）。
 */
@Injectable()
export class LogsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ListLogsQueryDto) {
    const { skip, take } = prismaSkipTake(query.page, query.size);

    const where: Prisma.LogOperWhereInput = {
      ...(query.module ? { module: { contains: query.module, mode: 'insensitive' } } : {}),
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.targetType ? { targetType: query.targetType } : {}),
      ...(query.targetId ? { targetId: query.targetId } : {}),
      ...(query.success !== undefined ? { success: query.success } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.logOper.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.logOper.count({ where }),
    ]);

    return paginate(items, total, query.page, query.size);
  }

  async detail(id: string) {
    const log = await this.prisma.logOper.findUnique({ where: { id } });
    if (!log) throw new NotFoundException('审计日志不存在');
    return log;
  }
}