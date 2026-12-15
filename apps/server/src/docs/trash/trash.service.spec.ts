import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { ConflictException, ForbiddenException, Logger } from '@nestjs/common';
import { TrashService } from './trash.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';

const owner: AuthUser = { id: 'u1', email: 'owner@example.com', role: 'USER' };
const editor: AuthUser = { id: 'u3', email: 'editor@example.com', role: 'USER' };

const NOW = Date.now();
const DAY_MS = 24 * 60 * 60 * 1000;

const space = {
  id: 'sp1',
  name: '产品文档',
  slug: 'product-docs',
  description: null,
  visibility: 'INTERNAL',
  status: 'ACTIVE',
  ownerId: 'u1',
  createdAt: new Date(),
  createdBy: 'u1',
  updatedAt: new Date(),
  deletedAt: null,
  deletedBy: null,
};

function deletedDocument(overrides: Record<string, unknown> = {}) {
  return {
    id: 'd1',
    spaceId: 'sp1',
    folderId: 'f1',
    name: '旧版验收',
    ext: 'docx',
    path: '测试/旧版验收.docx',
    currentVersionNo: 3,
    status: 'DELETED',
    deletedAt: new Date(NOW - DAY_MS),
    deletedBy: 'u2',
    purgeAt: new Date(NOW + 3 * DAY_MS - 60_000),
    ...overrides,
  };
}

interface MockOptions {
  space?: Record<string, unknown> | null;
  memberRole?: 'VIEWER' | 'EDITOR' | 'OWNER' | null;
  document?: Record<string, unknown> | null;
  folder?: Record<string, unknown> | null;
  listRows?: Array<Record<string, unknown>>;
  total?: number;
  spaceRows?: Array<Record<string, unknown>>;
  expiredRows?: Array<Record<string, unknown>>;
}

function buildService(options: MockOptions = {}) {
  const prisma = {
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('COUNT(*)')) {
        return [{ count: options.total ?? (options.listRows ?? []).length }];
      }
      if (sql.includes('WHERE d.id =')) {
        return options.document === null ? [] : [options.document ?? deletedDocument()];
      }
      if (sql.includes('ORDER BY d."deletedAt" DESC')) {
        return options.listRows ?? [];
      }
      if (sql.includes('ORDER BY d."deletedAt" ASC')) {
        return options.spaceRows ?? [];
      }
      if (sql.includes('ORDER BY d."purgeAt" ASC')) {
        return options.expiredRows ?? [];
      }
      return [];
    }),
    $executeRaw: jest.fn(async () => 1),
    $transaction: jest.fn(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: unknown) => Promise<unknown>)(prisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    }),
    docSpace: {
      findFirst: jest.fn(async () =>
        options.space === null ? null : (options.space ?? space),
      ),
    },
    docSpaceMember: {
      findUnique: jest.fn(async () =>
        options.memberRole ? { role: options.memberRole } : null,
      ),
    },
    docFolder: {
      findFirst: jest.fn(async () =>
        options.folder === null ? null : (options.folder ?? { id: 'f1', path: '测试' }),
      ),
    },
    docDocument: {
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => ({ ...deletedDocument(), id: where.id, ...data }),
      ),
    },
    docActivity: {
      create: jest.fn(
        async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'a1',
          createdAt: new Date(),
          ...data,
        }),
      ),
    },
  };

  return {
    prisma,
    service: new TrashService(prisma as unknown as PrismaService, {
      notifyDocumentEvent: jest.fn(async () => undefined),
    } as never),
  };
}

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

describe('TrashService', () => {
  it('list：返回删除人/时间/原目录，remainingDays 向上取整且过期按 0', async () => {
    const { service } = buildService({
      listRows: [
        {
          ...deletedDocument({
            id: 'd1',
            name: '旧版验收',
            ext: 'docx',
            path: '测试/旧版验收.docx',
            folderId: 'f1',
            deletedBy: 'u2',
            deletedByName: '李四',
            purgeAt: new Date(NOW + 3 * DAY_MS - 60_000),
          }),
        },
        {
          ...deletedDocument({
            id: 'd2',
            name: '过期文档',
            purgeAt: new Date(NOW - DAY_MS),
          }),
        },
      ],
      total: 2,
    });

    const page = await service.list('sp1', { page: 1, size: 20 }, owner);

    expect(page.meta).toMatchObject({ page: 1, size: 20, total: 2 });
    expect(page.items[0]).toMatchObject({
      id: 'd1',
      name: '旧版验收',
      ext: 'docx',
      path: '测试/旧版验收.docx',
      folderId: 'f1',
      deletedBy: 'u2',
      deletedByName: '李四',
      remainingDays: 3,
    });
    expect(page.items[0].deletedAt).toBeInstanceOf(Date);
    expect(page.items[1]).toMatchObject({ id: 'd2', remainingDays: 0 });
  });

  it('restoreFromTrash：原目录已删除 → 回根目录并修改 path', async () => {
    const { service, prisma } = buildService({
      document: deletedDocument({ folderId: 'f-gone', ext: 'md', path: '测试/旧版验收.md' }),
      folder: null,
    });

    const restored = await service.restoreFromTrash('d1', owner);

    expect(restored).toMatchObject({
      id: 'd1',
      folderId: null,
      path: '旧版验收.md',
      status: 'ACTIVE',
      restoredToRoot: true,
    });
    expect(prisma.docDocument.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'd1' },
        data: expect.objectContaining({
          folderId: null,
          path: '旧版验收.md',
          deletedAt: null,
          deletedBy: null,
          status: 'ACTIVE',
          purgeAt: null,
        }),
      }),
    );
    const activity = prisma.docActivity.create.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(activity.data).toMatchObject({ action: 'RESTORE' });
    expect(String(activity.data.summary)).toContain('根目录');
  });

  it('restoreFromTrash：原目录仍存在 → 回到原目录', async () => {
    const { service, prisma } = buildService({ folder: { id: 'f1', path: '测试' } });

    const restored = await service.restoreFromTrash('d1', owner);

    expect(restored).toMatchObject({
      folderId: 'f1',
      path: '测试/旧版验收.docx',
      restoredToRoot: false,
    });
    expect(prisma.docDocument.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ folderId: 'f1', path: '测试/旧版验收.docx' }),
      }),
    );
  });

  it('restoreFromTrash：停用空间 → 409 DOCS_409_SPACE_DISABLED', async () => {
    const { service } = buildService({
      space: { ...space, status: 'DISABLED' },
    });

    const error = await service.restoreFromTrash('d1', owner).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'DOCS_409_SPACE_DISABLED',
    });
  });

  it('purgeDocument：空间名确认不匹配 → 409 DOCS_409_CONFIRM_MISMATCH 且不落库', async () => {
    const { service, prisma } = buildService();

    const error = await service
      .purgeDocument('d1', { confirmName: '错误的空间名' }, owner)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'DOCS_409_CONFIRM_MISMATCH',
    });
    expect(prisma.docActivity.create).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('purgeDocument：文档未删除 → 409 DOCS_409_NOT_IN_TRASH', async () => {
    const { service, prisma } = buildService({
      document: deletedDocument({ deletedAt: null, status: 'ACTIVE' }),
    });

    const error = await service
      .purgeDocument('d1', { confirmName: '产品文档' }, owner)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'DOCS_409_NOT_IN_TRASH',
    });
    expect(prisma.docActivity.create).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('purgeDocument：先写 PURGE 流水（含 path/name/versionNo）再物理删除', async () => {
    const { service, prisma } = buildService();

    const result = await service.purgeDocument('d1', { confirmName: '产品文档' }, owner);

    expect(result).toEqual({ id: 'd1', purged: true });
    const activity = prisma.docActivity.create.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(activity.data).toMatchObject({
      documentId: 'd1',
      action: 'PURGE',
      detail: { path: '测试/旧版验收.docx', name: '旧版验收', versionNo: 3 },
    });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('clearSpaceTrash：逐条写 PURGE 并返回 purged 数量', async () => {
    const { service, prisma } = buildService({
      spaceRows: [deletedDocument({ id: 'd1' }), deletedDocument({ id: 'd2' })],
    });

    const result = await service.clearSpaceTrash('sp1', { confirmName: '产品文档' }, owner);

    expect(result).toEqual({ purged: 2 });
    expect(prisma.docActivity.create).toHaveBeenCalledTimes(2);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
  });

  it('clearSpaceTrash：非 OWNER/管理员 → 403 DOCS_403_SPACE_ACCESS', async () => {
    const { service } = buildService({ memberRole: 'EDITOR' });

    const error = await service
      .clearSpaceTrash('sp1', { confirmName: '产品文档' }, editor)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      code: 'DOCS_403_SPACE_ACCESS',
    });
  });

  it('purgeExpired：删除 purgeAt <= now 的文档，actor 为 system', async () => {
    const now = new Date(NOW);
    const { service, prisma } = buildService({
      expiredRows: [deletedDocument({ id: 'd1', purgeAt: new Date(NOW - DAY_MS) })],
    });

    const result = await service.purgeExpired(now);

    expect(result).toEqual({ purged: 1, scanned: 1, failed: 0 });
    const activity = prisma.docActivity.create.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(activity.data).toMatchObject({
      documentId: 'd1',
      action: 'PURGE',
      actorId: 'system',
      actorName: 'system',
    });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('purgeExpired：没有到期文档时直接返回 0', async () => {
    const { service, prisma } = buildService({ expiredRows: [] });

    const result = await service.purgeExpired(new Date(NOW));

    expect(result).toEqual({ purged: 0, scanned: 0, failed: 0 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});