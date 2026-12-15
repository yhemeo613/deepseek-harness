import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SearchService } from './search.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { BlobStore } from '../storage/blob-store.js';
import type { AuthUser } from '../../auth/auth.types.js';

const user: AuthUser = { id: 'u1', email: 'u1@example.com', role: 'USER' };

function row(versionNo: number, content: string, currentVersionNo = 3) {
  return {
    versionId: `v${versionNo}`,
    versionNo,
    title: '登录改版',
    ext: 'html',
    content,
    document: {
      id: 'd1',
      name: '登录改版',
      path: '需求/登录改版.html',
      ext: 'html',
      currentVersionNo,
    },
  };
}

function buildPrisma(rows: unknown[]) {
  return {
    docSearchIndex: {
      findMany: jest.fn(async () => rows),
      findUnique: jest.fn(async () => null),
      upsert: jest.fn(async () => ({})),
    },
    docDocument: { findMany: jest.fn(async () => []) },
    docVersion: { findMany: jest.fn(async () => []) },
  };
}

function buildService(prisma: ReturnType<typeof buildPrisma>): SearchService {
  const blobStore: BlobStore = {
    put: jest.fn(async () => undefined),
    get: jest.fn(async () => Buffer.from('')),
    exists: jest.fn(async () => true),
    delete: jest.fn(async () => undefined),
  };
  return new SearchService(prisma as unknown as PrismaService, blobStore);
}

describe('SearchService', () => {
  let prisma: ReturnType<typeof buildPrisma>;

  beforeEach(() => {
    prisma = buildPrisma([
      row(3, '当前版本包含验收标准与上线检查项'),
      row(1, '历史版本验收标准草案'),
    ]);
  });

  it('同一文档多版本命中合并为一条，当前版本优先', async () => {
    const service = buildService(prisma);
    const result = await service.search(
      { q: '验收标准', page: 1, size: 20, includeHistory: true },
      user,
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      documentId: 'd1',
      currentVersionNo: 3,
      hitVersionNo: 3,
      behind: 0,
      isCurrent: true,
      folderPath: '需求',
    });
    expect(result.items[0].hits.map((hit) => hit.versionNo)).toEqual([3, 1]);
    expect(result.items[0].hits[1]).toMatchObject({ behind: 2, isCurrent: false });
  });

  it('只命中历史版本时标注落后版本数', async () => {
    prisma = buildPrisma([row(1, '历史版本验收标准草案')]);
    const service = buildService(prisma);

    const result = await service.search(
      { q: '验收标准', page: 1, size: 20, includeHistory: true },
      user,
    );

    expect(result.items[0]).toMatchObject({
      hitVersionNo: 1,
      currentVersionNo: 3,
      behind: 2,
      isCurrent: false,
    });
  });

  it('includeHistory=false 时忽略历史命中', async () => {
    const service = buildService(prisma);
    const result = await service.search(
      { q: '验收标准', page: 1, size: 20, includeHistory: false },
      user,
    );

    // mock 中 V3 也命中，因此仍返回当前版本；把 V3 换成未命中内容后应无结果
    expect(result.items).toHaveLength(1);
    expect(result.items[0].isCurrent).toBe(true);

    prisma = buildPrisma([row(1, '历史版本验收标准草案')]);
    const noCurrent = await buildService(prisma).search(
      { q: '验收标准', page: 1, size: 20, includeHistory: false },
      user,
    );
    expect(noCurrent.items).toHaveLength(0);
  });

  it('标题命中但正文为空时 snippet 回退标题', async () => {
    prisma = buildPrisma([row(3, '')]);
    const result = await buildService(prisma).search(
      { q: '登录', page: 1, size: 20, includeHistory: true },
      user,
    );
    expect(result.items[0].snippet).toBe('登录改版');
  });

  it('普通用户查询会带空间可见性过滤', async () => {
    await buildService(prisma).search(
      { q: '验收标准', page: 1, size: 20, includeHistory: true },
      user,
    );

    const where = prisma.docSearchIndex.findMany.mock.calls[0][0] as {
      where: { space: { OR?: unknown[] } };
    };
    expect(where.where.space.OR).toEqual(
      expect.arrayContaining([
        { visibility: 'INTERNAL' },
        { ownerId: 'u1' },
        { members: { some: { userId: 'u1' } } },
      ]),
    );
  });
});