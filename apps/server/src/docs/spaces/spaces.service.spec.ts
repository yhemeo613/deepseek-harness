import { describe, expect, it, jest } from '@jest/globals';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { SpacesService } from './spaces.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';

const owner: AuthUser = { id: 'u1', email: 'owner@example.com', role: 'USER' };
const outsider: AuthUser = { id: 'u9', email: 'outsider@example.com', role: 'USER' };

interface MockOptions {
  space?: Record<string, unknown> | null;
  memberRole?: 'VIEWER' | 'EDITOR' | 'OWNER' | null;
}

function buildService(options: MockOptions = {}) {
  const prisma = {
    docSpace: {
      findUnique: jest.fn(async () => options.space ?? null),
      findMany: jest.fn(async () => []),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'sp1',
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
    docSpaceMember: {
      findUnique: jest.fn(async () =>
        options.memberRole ? { role: options.memberRole } : null,
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      count: jest.fn(async () => 1),
    },
    docDocument: {
      count: jest.fn(async () => 0),
      groupBy: jest.fn(async () => []),
    },
    $transaction: jest.fn(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: unknown) => Promise<unknown>)(prisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    }),
  };

  return {
    prisma,
    service: new SpacesService(prisma as unknown as PrismaService),
  };
}

const privateSpace = {
  id: 'sp1',
  name: '私有空间',
  slug: 'private-space',
  description: null,
  visibility: 'PRIVATE',
  status: 'ACTIVE',
  ownerId: 'u2',
  createdAt: new Date(),
  createdBy: 'u2',
  updatedAt: new Date(),
  deletedAt: null,
  deletedBy: null,
};

describe('SpacesService', () => {
  it('create：创建空间时在同一事务内自动写入 OWNER 成员', async () => {
    const { service, prisma } = buildService();

    const created = await service.create(
      {
        name: '产品文档',
        slug: 'product-docs',
        visibility: 'INTERNAL',
      },
      owner,
    );

    expect(created).toMatchObject({
      id: 'sp1',
      slug: 'product-docs',
      memberRole: 'OWNER',
    });
    expect(prisma.docSpaceMember.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        spaceId: 'sp1',
        userId: 'u1',
        role: 'OWNER',
      }),
    });
  });

  it('create：slug 已存在 → 409 DOCS_409_SLUG_EXISTS', async () => {
    const { service } = buildService({ space: { id: 'existing' } });

    const error = await service
      .create(
        { name: '重复', slug: 'product-docs', visibility: 'INTERNAL' },
        owner,
      )
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'DOCS_409_SLUG_EXISTS',
    });
  });

  it('get：PRIVATE 空间非成员 → 403 DOCS_403_SPACE_ACCESS', async () => {
    const { service } = buildService({ space: privateSpace, memberRole: null });

    const error = await service.get('sp1', outsider).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      code: 'DOCS_403_SPACE_ACCESS',
    });
  });

  it('get：PRIVATE 空间成员可读取，返回成员数与文档数', async () => {
    const { service } = buildService({ space: privateSpace, memberRole: 'VIEWER' });

    const detail = await service.get('sp1', owner);

    expect(detail).toMatchObject({
      id: 'sp1',
      memberRole: 'VIEWER',
      memberCount: 1,
      documentCount: 0,
    });
  });
});