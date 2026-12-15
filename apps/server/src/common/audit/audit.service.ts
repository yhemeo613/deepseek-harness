import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { sanitize } from './sanitize.js';
import type { Prisma } from '../../generated/prisma/client.js';

export interface AuditRecordInput {
  module: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  description?: string | null;
  requestMethod: string;
  requestUrl: string;
  requestId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  body?: unknown;
  before?: unknown;
  after?: unknown;
  success: boolean;
  errorMessage?: string | null;
  durationMs: number;
}

/**
 * 审计日志服务：写操作统一落 log_oper。
 * 写日志失败只记录警告，绝不阻断业务响应。
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditRecordInput): Promise<void> {
    try {
      const json = (value: unknown): Prisma.InputJsonValue | undefined => {
        const clean = sanitize(value);
        return clean === undefined ? undefined : (clean as Prisma.InputJsonValue);
      };

      await this.prisma.logOper.create({
        data: {
          module: input.module.slice(0, 50),
          action: input.action.slice(0, 50),
          targetType: input.targetType?.slice(0, 50) ?? null,
          targetId: input.targetId?.slice(0, 64) ?? null,
          description: input.description?.slice(0, 200) ?? null,
          requestMethod: input.requestMethod.slice(0, 10),
          requestUrl: input.requestUrl.slice(0, 300),
          requestId: input.requestId?.slice(0, 64) ?? null,
          actorId: input.actorId?.slice(0, 64) ?? null,
          actorName: input.actorName?.slice(0, 100) ?? null,
          ip: input.ip?.slice(0, 64) ?? null,
          userAgent: input.userAgent?.slice(0, 300) ?? null,
          body: json(input.body),
          before: json(input.before),
          after: json(input.after),
          success: input.success,
          errorMessage: input.errorMessage?.slice(0, 500) ?? null,
          durationMs: Math.max(0, Math.round(input.durationMs)),
        },
      });
    } catch (error) {
      this.logger.warn(
        `审计日志写入失败（不影响业务）: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}