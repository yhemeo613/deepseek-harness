import { describe, expect, it, jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import { FoldersService } from './folders.service.js';
import type { SpacesService } from './spaces.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';

const editor: AuthUser = { id: 'u1', email: 'editor@example.com', role: 'USER' };

function folderRow(overrides: Record<string, unknown>) {
  return {
    id: 'folder',
    spaceId: 'sp1',
    parentId: null as string | null,
    name: 'A',
    path: 'A',
    sort: 0,
    createdAt: new Date(),
    createdBy: 'u1',
    updatedAt: new Date(),
    deletedAt: null,
    deletedBy: null,
    ...overrides,
  };
}

function buildService() {
  const prisma = {
    docFolder: {
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'new-folder',
        ...data,
      })),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => ({ id: where.id, ...data }),
      ),
    },
    docDocument: {
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => ({ id: where.id, ...data }),
      ),
    },
    docActivity: {
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    $transaction: jest.fn(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: unknown) => Promise<unknown>)(prisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    }),
  };

  const spacesService = {
    requireSpaceAccess: jest.fn(async () => ({
      space: { id: 'sp1', status: 'ACTIVE' },
      memberRole: 'OWNER' as const,
    })),
  };

  return {
    prisma,
    spacesService,
    service: new FoldersService(
      prisma as unknown as PrismaService,
      spacesService as unknown as SpacesService,
    ),
  };
}

describe('FoldersService', () => {
  it('create：同空间同路径重名 → 409 DOCS_409_FOLDER_EXISTS', async () => {
    const { service, prisma } = buildService();
    prisma.docFolder.findFirst.mockResolvedValueOnce({ id: 'duplicated' } as never);

    const error = await service
      .create('sp1', { name: '设计' }, editor)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'DOCS_409_FOLDER_EXISTS',
    });
    expect(prisma.docFolder.create).not.toHaveBeenCalled();
  });

  it('create：子目录 path = 父 path + "/" + name', async () => {
    const { service, prisma } = buildService();
    prisma.docFolder.findFirst
      .mockResolvedValueOnce({ id: 'parent', path: 'docs' } as never) // 父目录
      .mockResolvedValueOnce(null); // 路径查重

    const created = await service.create(
      'sp1',
      { name: 'api', parentId: 'parent' },
      editor,
    );

    expect(created).toMatchObject({
      spaceId: 'sp1',
      parentId: 'parent',
      path: 'docs/api',
    });
  });

  it('remove：目录下仍有子目录或文档 → 409 DOCS_409_FOLDER_NOT_EMPTY', async () => {
    const { service, prisma } = buildService();
    prisma.docFolder.findUnique.mockResolvedValueOnce(
      folderRow({ id: 'f1', path: 'A' }) as never,
    );
    prisma.docFolder.count.mockResolvedValueOnce(1);

    const error = await service
      .remove('f1', editor)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'DOCS_409_FOLDER_NOT_EMPTY',
    });
  });

  it('remove：空目录软删除成功', async () => {
    const { service, prisma } = buildService();
    prisma.docFolder.findUnique.mockResolvedValueOnce(
      folderRow({ id: 'f1', path: 'A' }) as never,
    );

    const result = await service.remove('f1', editor);

    expect(result).toEqual({ id: 'f1' });
    expect(prisma.docFolder.update).toHaveBeenCalledWith({
      where: { id: 'f1' },
      data: expect.objectContaining({ deletedAt: expect.any(Date) }),
    });
  });

  it('update：重命名目录时重算后代目录与文档 path，并逐文档写 RENAME 活动', async () => {
    const { service, prisma } = buildService();
    prisma.docFolder.findUnique.mockResolvedValueOnce(
      folderRow({ id: 'a', path: 'A' }) as never,
    );
    prisma.docFolder.findMany.mockResolvedValueOnce([
      { id: 'child', path: 'A/sub' },
    ] as never);
    prisma.docDocument.findMany.mockResolvedValueOnce([
      { id: 'doc1', path: 'A/sub/f.md' },
    ] as never);

    const result = await service.update('a', { name: 'B' }, editor);

    expect(prisma.docFolder.update).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: { name: 'B', parentId: null, path: 'B' },
    });
    expect(prisma.docFolder.update).toHaveBeenCalledWith({
      where: { id: 'child' },
      data: { path: 'B/sub' },
    });
    expect(prisma.docDocument.update).toHaveBeenCalledWith({
      where: { id: 'doc1' },
      data: { path: 'B/sub/f.md' },
    });
    expect(prisma.docActivity.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          documentId: 'doc1',
          action: 'RENAME',
          summary: expect.stringContaining('A → B'),
        }),
      ],
    });
    expect(result).toMatchObject({
      path: 'B',
      affectedFolders: 2,
      affectedDocuments: 1,
    });
  });

  it('update：移动目录到自身后代 → 409 DOCS_409_FOLDER_CYCLE', async () => {
    const { service, prisma } = buildService();
    prisma.docFolder.findUnique.mockResolvedValueOnce(
      folderRow({ id: 'a', path: 'A' }) as never,
    );
    prisma.docFolder.findFirst.mockResolvedValueOnce(
      folderRow({ id: 'child', parentId: 'a', path: 'A/sub' }) as never,
    );

    const error = await service
      .update('a', { parentId: 'child' }, editor)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'DOCS_409_FOLDER_CYCLE',
    });
  });
});