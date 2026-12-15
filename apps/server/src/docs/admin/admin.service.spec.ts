import { describe, expect, it, jest } from '@jest/globals';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PERMS_KEY } from '../../common/decorators/require-perms.decorator.js';
import { AUDIT_KEY } from '../../common/audit/audit.decorator.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { RedisService } from '../../redis/redis.service.js';
import { AdminController } from './admin.controller.js';
import { AdminService, DOCS_SETTINGS_KEY } from './admin.service.js';
import { cleanupOrphansSchema } from './dto/admin.dto.js';

interface MockOptions {
  counts?: { spaces?: number; documents?: number; versions?: number; assets?: number; blobs?: number };
  storageBytes?: number | null;
  trashCount?: number;
  redisGet?: () => Promise<string | null>;
  redisSet?: () => Promise<void>;
  blobs?: Array<{ sha: string; size: number }>;
  deleted?: number;
}

function buildService(options: MockOptions = {}) {
  const counts = {
    spaces: 3,
    documents: 12,
    versions: 40,
    assets: 7,
    blobs: 25,
    ...options.counts,
  };
  const prisma = {
    docSpace: { count: jest.fn(async () => counts.spaces) },
    docDocument: { count: jest.fn(async () => counts.documents) },
    docVersion: { count: jest.fn(async () => counts.versions) },
    docAsset: { count: jest.fn(async () => counts.assets) },
    docBlob: {
      count: jest.fn(async () => counts.blobs),
      aggregate: jest.fn(async () => ({
        _sum: { size: options.storageBytes === undefined ? 1024 : options.storageBytes },
      })),
      findMany: jest.fn(async () => options.blobs ?? []),
      deleteMany: jest.fn(async () => ({ count: options.deleted ?? (options.blobs?.length ?? 0) })),
    },
    $queryRaw: jest.fn(async () => [{ count: options.trashCount ?? 4 }]),
  };
  const redis = {
    get: jest.fn(options.redisGet ?? (async () => null)),
    set: jest.fn(options.redisSet ?? (async () => undefined)),
  };
  const config = {
    get: jest.fn((key: string) => (key === 'DOCS_MAX_UPLOAD_MB' ? 50 : undefined)),
  };

  return {
    prisma,
    redis,
    config,
    service: new AdminService(
      prisma as unknown as PrismaService,
      redis as unknown as RedisService,
      config as unknown as ConfigService,
    ),
  };
}

describe('AdminService', () => {
  it('cleanup 参数缺省：空 body 按 dry-run=true 处理', () => {
    expect(cleanupOrphansSchema.parse(undefined)).toEqual({ dryRun: true });
  });

  it('stats：聚合空间/文档/版本/回收站/资产/blob/容量', async () => {
    const { service, prisma } = buildService({ storageBytes: 2048, trashCount: 6 });

    const stats = await service.getStats();

    expect(stats).toEqual({
      spaces: 3,
      documents: 12,
      versions: 40,
      trashDocuments: 6,
      assets: 7,
      blobs: 25,
      storageBytes: 2048,
    });
    expect(prisma.docDocument.count).toHaveBeenCalledWith({ where: { status: 'ACTIVE' } });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('stats：容量为空时 storageBytes 归零', async () => {
    const { service } = buildService({ storageBytes: null });

    const stats = await service.getStats();

    expect(stats.storageBytes).toBe(0);
  });

  it('settings：Redis 无值 → 返回默认开关（上限取环境变量）', async () => {
    const { service } = buildService({ redisGet: async () => null });

    await expect(service.getSettings()).resolves.toEqual({
      historySearchEnabled: true,
      imageUploadEnabled: true,
      maxUploadMb: 50,
    });
  });

  it('settings：Redis 部分字段 → 与默认值合并', async () => {
    const { service } = buildService({
      redisGet: async () => JSON.stringify({ historySearchEnabled: false, maxUploadMb: 80 }),
    });

    await expect(service.getSettings()).resolves.toEqual({
      historySearchEnabled: false,
      imageUploadEnabled: true,
      maxUploadMb: 80,
    });
  });

  it('settings：Redis 异常 → 返回默认并告警（不抛错）', async () => {
    const { service } = buildService({
      redisGet: async () => {
        throw new Error('redis down');
      },
    });

    await expect(service.getSettings()).resolves.toEqual({
      historySearchEnabled: true,
      imageUploadEnabled: true,
      maxUploadMb: 50,
    });
  });

  it('settings PATCH：合并当前值后写回 Redis 并返回最新值', async () => {
    const { service, redis } = buildService({
      redisGet: async () => JSON.stringify({ maxUploadMb: 80 }),
    });

    const updated = await service.updateSettings({ imageUploadEnabled: false });

    expect(updated).toEqual({
      historySearchEnabled: true,
      imageUploadEnabled: false,
      maxUploadMb: 80,
    });
    expect(redis.set).toHaveBeenCalledWith(DOCS_SETTINGS_KEY, JSON.stringify(updated));
  });

  it('settings PATCH：Redis 写入失败 → 503', async () => {
    const { service } = buildService({
      redisSet: async () => {
        throw new Error('redis down');
      },
    });

    const error = await service.updateSettings({ imageUploadEnabled: false }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getResponse()).toMatchObject({
      code: 'DOCS_503_SETTINGS_STORE_UNAVAILABLE',
    });
  });

  it('cleanup dry-run：只统计候选，不调用删除', async () => {
    const { service, prisma } = buildService({
      blobs: [
        { sha: 'a', size: 100 },
        { sha: 'b', size: 250 },
      ],
    });

    const result = await service.cleanupOrphans({ dryRun: true });

    expect(result).toEqual({ dryRun: true, candidates: 2, bytes: 350 });
    expect(prisma.docBlob.findMany).toHaveBeenCalledWith({
      where: { refCount: { lte: 0 }, versions: { none: {} } },
      select: { sha: true, size: true },
    });
    expect(prisma.docBlob.deleteMany).not.toHaveBeenCalled();
  });

  it('cleanup 执行：删除候选 blob 并返回删除数', async () => {
    const { service, prisma } = buildService({
      blobs: [{ sha: 'a', size: 100 }],
      deleted: 1,
    });

    const result = await service.cleanupOrphans({ dryRun: false });

    expect(result).toEqual({ dryRun: false, candidates: 1, bytes: 100, deleted: 1 });
    expect(prisma.docBlob.deleteMany).toHaveBeenCalledWith({
      where: {
        sha: { in: ['a'] },
        refCount: { lte: 0 },
        versions: { none: {} },
      },
    });
  });
});

describe('AdminController 权限与审计', () => {
  it('读接口声明 docs:admin:read', () => {
    expect(Reflect.getMetadata(PERMS_KEY, AdminController.prototype.getStats)).toEqual({
      perms: ['docs:admin:read'],
      mode: 'AND',
    });
    expect(Reflect.getMetadata(PERMS_KEY, AdminController.prototype.getSettings)).toEqual({
      perms: ['docs:admin:read'],
      mode: 'AND',
    });
  });

  it('写接口声明 docs:admin:update 且清理任务写审计', () => {
    expect(Reflect.getMetadata(PERMS_KEY, AdminController.prototype.updateSettings)).toEqual({
      perms: ['docs:admin:update'],
      mode: 'AND',
    });
    expect(Reflect.getMetadata(PERMS_KEY, AdminController.prototype.cleanupOrphans)).toEqual({
      perms: ['docs:admin:update'],
      mode: 'AND',
    });
    expect(Reflect.getMetadata(AUDIT_KEY, AdminController.prototype.cleanupOrphans)).toMatchObject({
      module: 'docs:admin',
      action: 'cleanup-orphans',
    });
  });
});