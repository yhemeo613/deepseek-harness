import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { Env } from '../../config/env.schema.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { RedisService } from '../../redis/redis.service.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import type { CleanupOrphansDto, UpdateAdminSettingsDto } from './dto/admin.dto.js';

/** 功能开关的 Redis key；值为 DocAdminSettings 的 JSON */
export const DOCS_SETTINGS_KEY = 'docs:settings';

/** 与 contracts DocAdminSettings 对齐的管理端统计结构 */
export interface AdminStats {
  spaces: number;
  documents: number;
  versions: number;
  trashDocuments: number;
  assets: number;
  blobs: number;
  storageBytes: number;
}

/** 与 contracts DocAdminSettings 对齐的功能开关 */
export interface AdminSettings {
  historySearchEnabled: boolean;
  imageUploadEnabled: boolean;
  maxUploadMb: number;
}

export interface CleanupOrphansResult {
  dryRun: boolean;
  candidates: number;
  bytes: number;
  deleted?: number;
}

/** Redis 中开关值的校验：缺字段时按默认值补齐，类型错误整体回退默认 */
const storedSettingsSchema = z.object({
  historySearchEnabled: z.boolean().optional(),
  imageUploadEnabled: z.boolean().optional(),
  maxUploadMb: z.number().int().min(1).optional(),
});

/**
 * P3-418 管理端服务：容量统计、孤儿 blob 清理、功能开关。
 *
 * - 统计只覆盖未删除空间与 ACTIVE 文档；回收站数量必须走 `$queryRaw`，
 *   因为 Prisma 软删除扩展会自动过滤 `deletedAt`；
 * - 开关读写在 Redis，Redis 不可用时 GET 返回进程默认值并告警，
 *   PATCH 则抛出 503，避免前端误以为已保存；
 * - 孤儿 blob 清理默认 dry-run，显式 `dryRun=false` 才删除数据库行；
 *   对象存储中的文件删除留待后续工单（本地/S3 都可能被其他空间引用）。
 */
@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService<Env, true>,
  ) {}

  // ---------------------------------------------------------------- 统计

  async getStats(): Promise<AdminStats> {
    const [spaces, documents, versions, assets, blobs, storage, trashRows] = await Promise.all([
      this.prisma.docSpace.count(),
      this.prisma.docDocument.count({ where: { status: 'ACTIVE' } }),
      this.prisma.docVersion.count(),
      this.prisma.docAsset.count(),
      this.prisma.docBlob.count(),
      this.prisma.docBlob.aggregate({ _sum: { size: true } }),
      this.prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS count
          FROM doc_document
         WHERE "deletedAt" IS NOT NULL`,
    ]);

    return {
      spaces,
      documents,
      versions,
      trashDocuments: trashRows[0]?.count ?? 0,
      assets,
      blobs,
      storageBytes: storage._sum.size ?? 0,
    };
  }

  // ---------------------------------------------------------------- 功能开关

  /** 读取开关；Redis 缺省/损坏/不可用均回退到默认值 */
  async getSettings(): Promise<AdminSettings> {
    const defaults = this.defaultSettings();
    try {
      const raw = await this.redis.get(DOCS_SETTINGS_KEY);
      if (!raw) return defaults;

      const parsed = storedSettingsSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        this.logger.warn('docs:settings 内容格式非法，已回退默认开关');
        return defaults;
      }

      return {
        historySearchEnabled: parsed.data.historySearchEnabled ?? defaults.historySearchEnabled,
        imageUploadEnabled: parsed.data.imageUploadEnabled ?? defaults.imageUploadEnabled,
        maxUploadMb: parsed.data.maxUploadMb ?? defaults.maxUploadMb,
      };
    } catch (error) {
      this.logger.warn(
        `读取 docs:settings 失败，使用默认开关: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return defaults;
    }
  }

  /** 合并写入开关；Redis 不可用时抛 503（不落库，也不假装成功） */
  async updateSettings(dto: UpdateAdminSettingsDto): Promise<AdminSettings> {
    const current = await this.getSettings();
    const next: AdminSettings = {
      historySearchEnabled: dto.historySearchEnabled ?? current.historySearchEnabled,
      imageUploadEnabled: dto.imageUploadEnabled ?? current.imageUploadEnabled,
      maxUploadMb: dto.maxUploadMb ?? current.maxUploadMb,
    };

    try {
      await this.redis.set(DOCS_SETTINGS_KEY, JSON.stringify(next));
    } catch (error) {
      this.logger.error(
        `写入 docs:settings 失败: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new ServiceUnavailableException({
        code: 'DOCS_503_SETTINGS_STORE_UNAVAILABLE',
        message: '功能开关存储暂不可用，请稍后重试',
      });
    }

    AuditContext.set({
      targetId: DOCS_SETTINGS_KEY,
      before: current,
      after: next,
    });
    return next;
  }

  private defaultSettings(): AdminSettings {
    return {
      historySearchEnabled: true,
      imageUploadEnabled: true,
      maxUploadMb: this.configService.get('DOCS_MAX_UPLOAD_MB', { infer: true }),
    };
  }

  // ---------------------------------------------------------------- 孤儿 blob

  /**
   * 清理没有被任何版本引用且 refCount<=0 的 blob。
   *
   * dry-run 只统计候选与占用字节；执行时删除数据库行，`doc_artifact`
   * 通过外键级联清理。对象存储文件（本地磁盘/S3）本工单不删除，
   * 留给后续对象存储生命周期任务，避免误删仍被其他引用方使用的文件。
   */
  async cleanupOrphans(dto: CleanupOrphansDto): Promise<CleanupOrphansResult> {
    const candidates = await this.prisma.docBlob.findMany({
      where: {
        refCount: { lte: 0 },
        versions: { none: {} },
      },
      select: { sha: true, size: true },
    });

    const bytes = candidates.reduce((sum, blob) => sum + blob.size, 0);
    const dryRun = dto.dryRun;

    if (dryRun || candidates.length === 0) {
      AuditContext.set({
        targetId: 'cleanup-orphans',
        after: { dryRun, candidates: candidates.length, bytes },
      });
      return { dryRun, candidates: candidates.length, bytes, ...(dryRun ? {} : { deleted: 0 }) };
    }

    // 再次带上候选条件，避免与并发写入产生竞态后误删新引用的 blob。
    const deleted = await this.prisma.docBlob.deleteMany({
      where: {
        sha: { in: candidates.map((blob) => blob.sha) },
        refCount: { lte: 0 },
        versions: { none: {} },
      },
    });

    AuditContext.set({
      targetId: 'cleanup-orphans',
      before: { shas: candidates.map((blob) => blob.sha) },
      after: { dryRun, candidates: candidates.length, bytes, deleted: deleted.count },
    });

    return { dryRun, candidates: candidates.length, bytes, deleted: deleted.count };
  }
}